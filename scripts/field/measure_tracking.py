"""Measure 1080p tracking offline with three cached CC0 recordings."""

from fractions import Fraction
import hashlib
from pathlib import Path
import subprocess
from tempfile import mkdtemp

import av

import build
import long_edit
import validation

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / ".cache" / "hd-field-repro"
FPS = 30
# Take, in-point, duration, first and last x in source pixels, smoothstep.
SHOTS = [
    ("takeoff", 81, 62, 1188, 748, False),
    ("forest", 12, 51, 310, 724, True),
    ("ocean", 29, 69, 884, 332, False),
    ("takeoff", 7, 61, 272, 1004, True),
    ("forest", 83, 57, 1300, 916, False),
]


def originals():
    paths = {name: build.fetch(name, offline=True) for name in ("forest", "ocean")}
    source = validation.SOURCES["takeoff"]
    path = validation.OUTPUT / "originals" / "takeoff.webm"
    data = path.read_bytes()
    if len(data) != source["bytes"] or hashlib.sha256(data).hexdigest() != source["sha256"]:
        raise ValueError("Unexpected size or SHA-256 digest for takeoff.webm")
    return {**paths, "takeoff": path}


def sample(path):
    with av.open(path) as src:
        n = 0
        for frame in src.decode(video=0):
            if frame.pts * frame.time_base >= 3 + Fraction(n, FPS):
                if (frame.width, frame.height) != (1920, 1080) or frame.is_corrupt:
                    raise ValueError(f"Invalid HD frame in {path.name}")
                yield frame
                n += 1
                if n == 150:
                    return


def encode(path, frames, profile, count):
    width, height, crf = profile
    with av.open(path, "w") as dst:
        stream = dst.add_stream("libx264", rate=FPS)
        stream.cctx.width, stream.cctx.height = width, height
        stream.cctx.pix_fmt = "yuv420p"
        stream.cctx.options = {"preset": "veryfast", "crf": str(crf), "threads": "4"}
        for i, frame in enumerate(frames):
            frame = frame.reformat(width, height, format="yuv420p", interpolation="BICUBIC")
            frame.pts, frame.time_base = i, Fraction(1, FPS)
            dst.mux(stream.encode(frame))
        dst.mux(stream.encode())
    long_edit.verify(path, count, profile, fps=FPS)


def moving(folder, cuts, positions):
    frames = long_edit.assemble(folder, cuts, fps=FPS)
    for frame, x in zip(frames, positions, strict=True):
        graph = av.filter.Graph()
        graph.threads = 1
        graph.link_nodes(graph.add_buffer(template=frame), graph.add("crop", f"606:1080:{x}:0:exact=1"),
                         graph.add("buffersink"))
        graph.configure()
        graph.push(frame)
        yield graph.pull()


def shifted_forest(path):
    # Both forest paths remain wholly visible after removing the leftmost
    # 128 columns. Encode the translated recording independently.
    for frame in sample(path):
        graph = av.filter.Graph()
        graph.threads = 1
        graph.link_nodes(graph.add_buffer(template=frame), graph.add("crop", "1792:1080:128:0"),
                         graph.add("pad", "1920:1080:0:0"), graph.add("buffersink"))
        graph.configure()
        graph.push(frame)
        yield graph.pull()


def main():
    paths = originals()
    OUTPUT.mkdir(parents=True, exist_ok=True)
    folder = Path(mkdtemp(prefix="run-", dir=OUTPUT))
    print(folder.relative_to(ROOT), flush=True)
    cuts, positions = [], []
    for name, first, count, left, right, ease in SHOTS:
        start = len(positions)
        cuts.append(dict(source=name + ".mp4", sourceStart=first, start=start, end=start + count))
        for i in range(count):
            t = i / (count - 1)
            if ease:
                t = t * t * (3 - 2 * t)
            positions.append(round(left + (right - left) * t))
    validation.write_json(folder / "truth.json", dict(cuts=cuts, xByFrame=positions))
    for name, path in paths.items():
        encode(folder / (name + ".mp4"), sample(path), (1920, 1080, 18), 150)
    encode(folder / "forest-shift.mp4", shifted_forest(paths["forest"]), (1920, 1080, 18), 150)
    encode(folder / "edit.mp4", moving(folder, cuts, positions), (1080, 1920, 24), len(positions))
    subprocess.run(["node", ROOT / "scripts" / "measure_tracking.mjs", folder],
                   check=True, cwd=ROOT, timeout=240)


if __name__ == "__main__":
    main()
