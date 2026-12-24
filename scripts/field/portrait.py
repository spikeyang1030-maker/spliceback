"""Render a silent 360x640 edit from the local 1280x720 MP4s made by long_edit.py."""

import argparse
import json
from pathlib import Path
import random
from tempfile import TemporaryDirectory

import av

import long_edit
from validation import write_json

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / ".cache" / "portrait"
PROFILE = (360, 640, 24)  # width, height, CRF
WIDTH, HEIGHT = long_edit.SOURCE[:2]
# Keep the full height and round the crop width down to an even 4:2:0 size.
CROP = HEIGHT * 9 // 16 // 2 * 2
TRAVEL = WIDTH - CROP
LONG_SEED = 582311
SHORT_X = [94, 317, 584, 796]
SHORT = [
    {"source": "skyline.mp4", "start": 0, "end": 55, "sourceStart": 8},
    {"source": "geese.mp4", "start": 55, "end": 118, "sourceStart": 52},
    {"source": "station.mp4", "start": 118, "end": 185, "sourceStart": 9},
    {"source": "skyline.mp4", "start": 185, "end": 240, "sourceStart": 127},
]


def load_edit(sources, long):
    data = json.loads((sources / "manifest.json").read_text(encoding="utf-8"))
    if data["fps"] != long_edit.FPS or (WIDTH, HEIGHT, long_edit.FPS) != (1280, 720, 24):
        raise ValueError("Expected 1280x720 originals at 24 fps")
    if long:
        edit = data["edits"][long_edit.EDIT]
        names, cuts = edit["sources"], edit["cuts"]
        frames = {name + ".mp4": n for name, n in long_edit.SOURCE_FRAMES.items()}
        count, length = 72, 180 * long_edit.FPS
    else:
        cuts = SHORT
        names = sorted({cut["source"] for cut in cuts})
        frames = {name: long_edit.SOURCE_FRAMES[Path(name).stem] for name in names}
        count, length = len(SHORT_X), 10 * long_edit.FPS
    if (not isinstance(names, list) or sorted(names) != sorted(frames)
            or not isinstance(cuts, list) or len(cuts) != count):
        raise ValueError("Unexpected sources or shot count")
    cursor = 0
    for cut in cuts:
        name = cut["source"]
        start, end, first = cut["start"], cut["end"], cut["sourceStart"]
        if (name not in frames or any(type(i) is not int for i in (start, end, first))
                or start != cursor or end <= start or not 0 <= first <= frames[name] - (end - start)):
            raise ValueError(f"Invalid shot: {cut}")
        cursor = end
    if cursor != length or {cut["source"] for cut in cuts} != set(frames):
        raise ValueError("Unexpected edit length or missing source")
    for name, n in frames.items():
        if data["sourceFrames"][name] != n:
            raise ValueError(f"Unexpected source length: {name}")
        long_edit.verify(sources / name, n, long_edit.SOURCE)
    return names, cuts, frames, length


def render(sources, cuts, offsets, width=CROP, height=HEIGHT):
    for cut, x in zip(cuts, offsets, strict=True):
        graph = None
        for frame in long_edit.assemble(sources, [cut]):
            if graph is None:
                # exact=1 preserves odd luma positions on 4:2:0 input.
                graph = av.filter.Graph()
                graph.link_nodes(graph.add_buffer(template=frame),
                                 graph.add("crop", f"{width}:{height}:{x}:0:exact=1"),
                                 graph.add("buffersink"))
                graph.configure()
            graph.push(frame)
            yield graph.pull()


def generate(sources, output=OUTPUT, *, long=False, seed=None, center=False):
    sources, output = sources.resolve(), output.resolve()
    if output.is_relative_to(sources):
        raise ValueError("Choose an output directory outside the source directory")
    for name in ("offset.mp4", "manifest.json"):
        target = output / name
        if target.exists() and not target.is_file():
            raise ValueError(f"Expected a file at {target}")
        if target.exists() and any(target.samefile(path) for path in sources.iterdir() if path.is_file()):
            raise ValueError(f"Output would overwrite a source file: {target}")
    if center and seed is not None:
        raise ValueError("Choose either --center or --seed")
    if long and not center and seed is None:
        seed = LONG_SEED

    try:
        names, cuts, frames, length = load_edit(sources, long)
    except (KeyError, TypeError) as exc:
        raise ValueError(f"Invalid source manifest in {sources}: {exc}") from exc
    profile = {"reference": "offset.mp4"}
    manifest = {}
    if seed is not None:
        rng = random.Random(seed)
        profile["xByCut"] = [rng.randrange(TRAVEL + 1) for _ in cuts]
        manifest["seed"] = seed
    else:
        profile["xByCut"] = [TRAVEL // 2] * len(cuts) if center else SHORT_X
        profile["travelPercentCycle"] = [50] if center else [100 * x / TRAVEL for x in SHORT_X]
    source_dir = sources.relative_to(ROOT) if sources.is_relative_to(ROOT) else sources
    manifest.update({
        "sourceDir": source_dir.as_posix(), "sourceFrames": frames,
        "fps": long_edit.FPS, "frames": length, "endExclusive": True,
        "sourceSize": [WIDTH, HEIGHT], "crop": {"width": CROP, "height": HEIGHT, "y": 0},
        "outputSize": PROFILE[:2], "crf": PROFILE[2], "profiles": {"offset": profile},
        "sources": names, "cuts": cuts,
    })
    output.mkdir(parents=True, exist_ok=True)
    # Stage both files privately so neither the encoder nor the JSON writer
    # truncates a source via a pre-existing link, even for the .part.mp4.
    with TemporaryDirectory(dir=output) as temp:
        movie = Path(temp) / profile["reference"]
        plan = Path(temp) / "manifest.json"
        long_edit.encode(movie, render(sources, cuts, profile["xByCut"]), PROFILE, length)
        write_json(plan, manifest)
        movie.replace(output / movie.name)
        plan.replace(output / plan.name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sources", type=Path, help="Directory generated by long_edit.py")
    parser.add_argument("--output", type=Path, default=OUTPUT,
                        help="Directory for offset.mp4 and manifest.json (default .cache/portrait)")
    parser.add_argument("--long", action="store_true",
                        help="Use all 72 manifest shots instead of four fixed shots")
    positions = parser.add_mutually_exclusive_group()
    positions.add_argument("--center", action="store_true", help="Center every shot")
    positions.add_argument("--seed", type=int,
                           help=f"Draw one x per shot (default fixed for short, {LONG_SEED} for long)")
    args = parser.parse_args()
    try:
        generate(args.sources, args.output, long=args.long, seed=args.seed, center=args.center)
    except (ValueError, OSError, av.FFmpegError) as exc:
        parser.error(str(exc))
