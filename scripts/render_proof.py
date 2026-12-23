"""Render the browser-generated SpliceBack example and its two-second extension.

Run verify_browser.mjs --pack first. Use only the local example it generated.
Then run python scripts/render_proof.py path/to/melt --output DIR.
For --source-sound use the two archives from verify_source_sound.mjs
--demo-only instead. See docs/cut.md for the complete build steps.
"""
import argparse
from pathlib import Path
import shutil
import subprocess
import tempfile
from zipfile import ZipFile

import av

from verify_mlt import FPS, PLAN, ROOT, extend_last, verify


GOP = 24
PROJECTS = [("road-trip.mlt", "cut.mp4", 0), ("longer.mlt", "extended.mp4", 2 * FPS)]


def check_web_video(path):
    data = path.read_bytes()
    if not 0 < data.find(b"moov") < data.find(b"mdat"):
        raise ValueError(f"{path.name} lacks a front-loaded MP4 index")
    with av.open(str(path)) as media:
        video = media.streams.video[0]
        if video.codec_context.name != "h264" or video.codec_context.pix_fmt != "yuv420p":
            raise ValueError(f"{path.name} must be H.264 yuv420p")
        key = -GOP
        for i, frame in enumerate(media.decode(video=0)):
            if frame.key_frame:
                key = i
            if i - key >= GOP:
                raise ValueError(f"{path.name} lacks a nearby keyframe at frame {i}")


def check_audio(base, path, extra):
    import numpy as np
    from verify_mix import samples, RATE

    with av.open(str(path)) as media:
        stream, = media.streams.audio
        assert stream.codec_context.name == "aac" and stream.start_time == 0
        assert stream.duration * stream.time_base == (240 + extra) / FPS, stream.duration
    output = samples(path, 2)
    unit = RATE // FPS
    start = 0
    for shot in PLAN["cuts"]:
        extra_frames = extra if shot == PLAN["cuts"][-1] else 0
        pos = (shot["sourceStart"] - extra_frames) * unit
        end = start + (shot["end"] - shot["start"] + extra_frames) * unit
        source = samples(base / shot["source"], 2)
        for channel in range(2):
            x = source[channel, pos:pos + end - start]
            y = output[channel, start:end]
            corr = (x @ y) / np.sqrt((x @ x) * (y @ y))
            assert corr > .97, (shot["source"], channel, corr)
        start = end
    print(f"Verified {start} AAC samples per channel against the five source ranges.")


def render(binary, base, sound):
    if sound:
        # The browser exported both decisions. Neither archive includes the finished edit.
        for label, (project, _, _) in zip(["bridge", "horn"], PROJECTS):
            with ZipFile(ROOT / (".cache/SpliceBack-" + label + ".zip")) as archive:
                for name in PLAN["sources"]:
                    original = base / name
                    if original.exists():
                        assert original.read_bytes() == archive.read(name)
                    else:
                        original.write_bytes(archive.read(name))
                (base / project).write_bytes(archive.read("recut.mlt"))
    else:
        with ZipFile(ROOT / "dist/SpliceBack-example.zip") as archive:
            for name in [*PLAN["sources"], "road-trip.mlt"]:
                (base / name).write_bytes(archive.read(name))
        extend_last(base, 2 * FPS)
    for project, filename, extra in PROJECTS:
        # Keep every MLT resource and consumer path relative to the project.
        codec = ["vcodec=libx264", "preset=slow", "crf=21.5", f"g={GOP}", "pix_fmt=yuv420p",
                 "movflags=+faststart", "real_time=-1", "threads=2"]
        if sound:
            from imageio_ffmpeg import get_ffmpeg_exe
            # Use PCM as the intermediate. Direct MLT AAC exports can include
            # the padding of the last packet in the MP4 presentation duration.
            raw = project + ".mkv"
            subprocess.run([binary, "-silent", project, "-consumer", "avformat:" + raw,
                            "vcodec=ffv1", "pix_fmt=yuv420p", "acodec=pcm_f32le", "ar=48000",
                            "channels=2", "real_time=-1", "threads=2"], cwd=base, check=True, timeout=90)
            subprocess.run([get_ffmpeg_exe(), "-loglevel", "error", "-i", raw,
                            "-c:v", "libx264", "-preset", "slow", "-crf", "21.5", "-g", str(GOP),
                            "-threads", "2", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
                            filename], cwd=base, check=True, timeout=90)
        else:
            subprocess.run([binary, "-silent", project, "-consumer", "avformat:" + filename, *codec, "an=1"],
                           cwd=base, check=True, timeout=90)
        path = base / filename
        check_web_video(path)
        verify(base, path, extra, sound=sound)
        if sound:
            check_audio(base, path, extra)
        if not extra:
            with av.open(str(path)) as media:
                start = PLAN["cuts"][-1]["start"]
                first = next(f for i, f in enumerate(media.decode(video=0)) if i == start)
                first.to_image().save(base / "lighthouse.jpg", quality=93)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("melt", help="Path to the melt executable")
    parser.add_argument("--output", required=True, type=Path, help="Directory for both MP4s and the poster")
    parser.add_argument("--source-sound", action="store_true",
                        help="Use both projects downloaded by verify_source_sound.mjs --demo-only")
    parser.add_argument("--overwrite", action="store_true", help="Replace existing regular output files")
    args = parser.parse_args()
    if not __debug__:
        parser.error("Run without -O so frame verification assertions are enabled.")
    binary = shutil.which(args.melt)
    if not binary:
        parser.error(f"Cannot find executable {args.melt}")
    binary = str(Path(binary).resolve())
    if args.output.is_symlink() or (args.output.exists() and not args.output.is_dir()):
        parser.error(f"Expected a directory at {args.output}")
    targets = [args.output / name for _, name, _ in PROJECTS]
    targets.append(args.output / "lighthouse.jpg")
    for target in targets:
        if target.is_symlink() or (target.exists() and not target.is_file()):
            parser.error(f"Refusing to replace {target}")
        if target.exists() and not args.overwrite:
            parser.error(f"{target} exists. Use --overwrite to replace it.")
    args.output.mkdir(parents=True, exist_ok=True)
    # Verify both encodes before publishing either one.
    with tempfile.TemporaryDirectory(dir=args.output) as folder:
        base = Path(folder)
        render(binary, base, args.source_sound)
        for target in targets:
            source = base / target.name
            if args.overwrite:
                source.replace(target)
            else:
                with source.open("rb") as src, target.open("xb") as dst:
                    shutil.copyfileobj(src, dst)
            print(f"{target} ({target.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
