"""Exercise moving crops in offline Chrome using two silent road-trip clips."""
import argparse
import base64
from fractions import Fraction
from itertools import islice
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile

import av
import numpy as np
from PIL import Image

import long_edit
import portrait
from validation import write_json

ROOT = portrait.ROOT

# Use even crop offsets on one shot and odd offsets on the other.
CUTS = [
    dict(source="mesa.mp4", start=0, end=48, sourceStart=24, x=342, dx=4),
    dict(source="alpine.mp4", start=48, end=96, sourceStart=82, x=551, dx=-4),
]
HD_CUTS = [
    dict(source="mesa.mp4", start=0, end=48, sourceStart=12, x=514, dx=6),
    dict(source="alpine.mp4", start=48, end=96, sourceStart=17, x=931, dx=-6),
]

# Cover both extremes and the columns between the UHD probe positions.
UHD_CUTS = [
    dict(source="mesa.mp4", start=0, end=48, sourceStart=12, x=0, dx=11),
    dict(source="alpine.mp4", start=48, end=96, sourceStart=17, x=2626, dx=-11),
]


def moving(output, cuts, height, fps):
    crop = height * 9 // 32 * 2
    for cut in cuts:
        frames = long_edit.assemble(output, [cut], fps=fps)
        graph = av.filter.Graph()
        for i, frame in enumerate(frames):
            if i == 0:
                # n counts from zero in each shot. exact=1 keeps odd x positions.
                expr = f"{crop}:{height}:{cut['x']}+({cut['dx']})*n:0:exact=1"
                graph.link_nodes(graph.add_buffer(template=frame), graph.add("crop", expr),
                                 graph.add("buffersink"))
                graph.configure()
            graph.push(frame)
            yield graph.pull()


def check_export(output, cuts, profile, fps, originals=None):
    # Check the re-opened project's MP4 against the full-width originals,
    # including pixels outside the portrait crop, on a sparse luma grid.
    movie = output / "wide.mp4"
    long_edit.verify(movie, cuts[-1]["end"], profile, fps=fps)

    def grid(frame):
        plane = frame.planes[0]
        y = np.frombuffer(plane, dtype=np.uint8).reshape(-1, plane.line_size)
        return y[:frame.height:8, :frame.width:8].astype(np.int16)

    expected = long_edit.assemble(originals or output, cuts, fps=fps)
    with av.open(movie) as src:
        errors = [float(np.abs(grid(a) - grid(b)).mean())
                  for a, b in zip(expected, src.decode(video=0), strict=True)]
    if max(errors) > 12:
        raise ValueError(f"Unexpected landscape content at frame {np.argmax(errors)}")
    print(f"{len(errors)} exported frames, worst mean luminance error {max(errors):.2f} / 255")


def turn_video(source, destination, clockwise):
    """Store a sideways copy with a display matrix that restores the original view."""
    with av.open(source) as src, av.open(destination, "w") as dst:
        track = src.streams.video[0]
        fps = track.average_rate
        stream = dst.add_stream("libx264", rate=fps)
        stream.cctx.width, stream.cctx.height = track.cctx.height, track.cctx.width
        stream.cctx.pix_fmt = "yuv420p"
        stream.cctx.options = {"crf": "17", "preset": "veryfast", "threads": "2"}
        # FFmpeg's display angle is counterclockwise.
        stream.set_display_rotation(90 if clockwise else -90)
        graph = av.filter.Graph()
        for i, frame in enumerate(src.decode(track)):
            if i == 0:
                graph.link_nodes(graph.add_buffer(template=frame),
                                 graph.add("transpose", "clock" if clockwise else "cclock"),
                                 graph.add("buffersink"))
                graph.configure()
            graph.push(frame)
            turned = graph.pull()
            turned.pts, turned.time_base = i, Fraction(1, fps)
            dst.mux(stream.encode(turned))
        dst.mux(stream.encode())
    with av.open(destination) as src:
        if next(src.decode(video=0)).rotation != (90 if clockwise else -90):
            raise ValueError("Missing display rotation")


def check_rotated(originals):
    # The edit and one take are physically stored in opposite orientations.
    # Keep the upright originals to score the exported MP4 independently.
    output = originals / "rotated"
    output.mkdir()
    first, second = (cut["source"] for cut in CUTS)
    for name in ["cuts.json", second]:
        shutil.copyfile(originals / name, output / name)
    turn_video(originals / "moving.mp4", output / "moving.mp4", clockwise=True)
    turn_video(originals / first, output / first, clockwise=False)
    print("Testing rotated MP4 tracks", flush=True)
    subprocess.run(["node", ROOT / "scripts" / "verify_motion.mjs", output, "360", "--render", "--local"],
                   check=True, cwd=ROOT, timeout=120)
    check_export(output, CUTS, long_edit.SOURCE, 24, originals)


def check(output, cuts, source, fps, count, offsets, widths, *, local=False):
    # Retime consecutive demo frames. No interpolation or repeats.
    for cut, offset in zip(cuts, offsets, strict=True):
        name = cut["source"]
        with av.open(ROOT / "demo" / name) as src:
            frames = islice(src.decode(video=0), offset, offset + count)
            long_edit.encode(output / name, frames, source, count, fps=fps)
    write_json(output / "cuts.json", cuts)
    for width in widths:
        profile = (width, width * 16 // 9, portrait.PROFILE[2])
        frames = moving(output, cuts, source[1], fps)
        long_edit.encode(output / "moving.mp4", frames, profile, cuts[-1]["end"], fps=fps)
        command = ["node", ROOT / "scripts" / "verify_motion.mjs", output, str(width), f"--rate={fps}"]
        if local:
            command.extend(["--local", "--render"])
        if source[0] == 3840:
            command.append("--uhd")
        subprocess.run(command, check=True, cwd=ROOT, timeout=120)
        if local or width == 1080:
            check_export(output, cuts, source, fps)


def check_uhd(output):
    # Scale consecutive demo pictures to UHD before computing the crops.
    # The browser sees neither this manifest nor the expected compositions.
    check(output, UHD_CUTS, (3840, 2160, 19), 30, 78, (12, 65), (1080,), local=True)
    comparison = output / "comparison.mp4"
    data = (output / "compare.html").read_bytes().split(b"data:video/mp4;base64,", 1)[1]
    comparison.write_bytes(base64.b64decode(data.split(b'"', 1)[0], validate=True))
    portrait = output / "reframed.mp4"
    long_edit.verify(comparison, 48, (842, 360), fps=30)
    long_edit.verify(portrait, 48, (1080, 1920), fps=30)

    def luma(frame):
        plane = frame.planes[0]
        y = np.frombuffer(plane, dtype=np.uint8).reshape(-1, plane.line_size)
        return y[:frame.height, :frame.width]

    def compare(view, original, i):
        target = Image.fromarray(original).resize(view.shape[::-1], Image.Resampling.BILINEAR)
        error = np.abs(view.astype(np.int16) - np.asarray(target)).mean()
        if error > 8:
            raise ValueError(f"Unexpected picture at frame {i}, size {view.shape}, mean error {error:.2f}")

    # After reopening, the user selects the second shot and holds the new
    # crop at x=271, entirely outside the original edit. Check all three views.
    originals = long_edit.assemble(output, UHD_CUTS[1:], fps=30)
    with av.open(comparison) as pair, av.open(portrait) as pan, av.open(output / "moving.mp4") as ref:
        frames = zip(originals, pair.decode(video=0), pan.decode(video=0),
                     islice(ref.decode(video=0), 48, 96), strict=True)
        for i, (take, preview, result, edit) in enumerate(frames):
            source, two = luma(take), luma(preview)
            compare(two[:, :640], source, i)
            compare(two[:, 640:], luma(edit), i)
            compare(luma(result), source[:, 271:271+1214], i)
    print("UHD comparison and new crop verified across all 48 frames", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pack-portrait", action="store_true",
                        help="Save the small 24 fps Shotcut project and separate reference for the GUI check")
    args = parser.parse_args()
    with TemporaryDirectory() as tmp:
        check(Path(tmp), CUTS, long_edit.SOURCE, 24, 144, (0, 0), (360,))
        if args.pack_portrait:
            folder = ROOT / ".cache"
            folder.mkdir(exist_ok=True)
            shutil.copyfile(Path(tmp) / "moving.mp4", folder / "portrait-oracle.mp4")
            with ZipFile(folder / "SpliceBack-portrait.zip", "w") as archive:
                for name in ("portrait.mlt", "mesa.mp4", "alpine.mp4"):
                    archive.write(Path(tmp) / name, name)
        else:
            check_rotated(Path(tmp))
            check(Path(tmp), HD_CUTS, (1920, 1080, 19), 30, 78, (12, 65), (720, 1080))
            uhd = Path(tmp) / "uhd"
            uhd.mkdir()
            check_uhd(uhd)
            for fps in (Fraction(24000, 1001), 25, Fraction(30000, 1001)):
                case = Path(tmp) / str(fps.numerator)
                case.mkdir()
                check(case, CUTS, long_edit.SOURCE, fps, 144, (0, 0), (360,), local=True)
            subprocess.run(["node", ROOT / "scripts" / "verify_footage.mjs",
                            Path(tmp) / "30000", Path(tmp) / "25", tmp],
                           check=True, cwd=ROOT, timeout=120)
