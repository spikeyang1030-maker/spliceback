"""Build the compact four-shot portrait demo under .cache/wide-demo from local CC0 takes."""

import argparse
import json
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory

import av

import long_edit
import portrait
from validation import write_json

OUTPUT = portrait.ROOT / ".cache" / "wide-demo"
TAKE_PROFILE = (1280, 720, 28)


def moving_reference():
    """Same cuts as the fixed demo, but pan the vertical window while editing."""
    plan = json.loads((OUTPUT / "manifest.json").read_bytes())
    profile = plan["profiles"]["offset"]
    positions = []
    for cut, center, travel in zip(plan["cuts"], profile["xByCut"], [120, 240, -300, -150], strict=True):
        n = cut["end"] - cut["start"]
        for i in range(n):
            t = i / (n - 1)
            positions.append(round(center + travel * (t * t * (3 - 2 * t) - .5)))
    if min(positions) < 0 or max(positions) > portrait.TRAVEL:
        raise ValueError("Moving crop exceeds the source")

    def frames():
        for frame, x in zip(long_edit.assemble(OUTPUT / "takes", plan["cuts"]), positions, strict=True):
            graph = av.filter.Graph()
            graph.link_nodes(graph.add_buffer(template=frame),
                             graph.add("crop", f"{portrait.CROP}:{portrait.HEIGHT}:{x}:0:exact=1"),
                             graph.add("buffersink"))
            graph.configure()
            graph.push(frame)
            yield graph.pull()

    folder = OUTPUT / "moving"
    folder.mkdir(exist_ok=True)
    profile.update(reference="tracking.mp4", xByFrame=positions)
    with TemporaryDirectory(dir=folder) as temp:
        stage = Path(temp)
        long_edit.encode(stage / "tracking.mp4", frames(), portrait.PROFILE, plan["frames"])
        write_json(stage / "manifest.json", plan)
        for name in ("tracking.mp4", "manifest.json"):
            (stage / name).replace(folder / name)


def generate(sources=None):
    bundled = sources is None
    if bundled:
        sources = portrait.ROOT / "docs" / "reveal" / "takes"
    sources = sources.resolve()
    takes = OUTPUT / "takes"
    if OUTPUT.resolve().is_relative_to(sources) or takes.resolve() == sources:
        raise ValueError("Use the original long_edit.py source directory outside the demo")
    names, _, frames, _ = portrait.load_edit(sources, long=False)
    takes.mkdir(parents=True, exist_ok=True)
    # Keep the full time range of each original, including unused footage.
    with TemporaryDirectory(dir=takes) as temp:
        stage = Path(temp)
        for name in names:
            shot = {"source": name, "sourceStart": 0, "start": 0, "end": frames[name]}
            if bundled:
                # Match the public source scrubber and downloadable projects byte for byte.
                long_edit.verify(sources / name, frames[name], TAKE_PROFILE)
                shutil.copyfile(sources / name, stage / name)
            else:
                long_edit.encode(stage / name, long_edit.assemble(sources, [shot]), TAKE_PROFILE, frames[name])
        write_json(stage / "manifest.json", {
            "fps": long_edit.FPS, "sourceFrames": frames, "crf": TAKE_PROFILE[2],
        })
        for name in [*names, "manifest.json"]:
            (stage / name).replace(takes / name)

    # Crop from the distributed takes so the reference and originals agree.
    portrait.generate(takes, OUTPUT)
    moving_reference()
    total = sum((takes / name).stat().st_size for name in names)
    total += (OUTPUT / "offset.mp4").stat().st_size + (OUTPUT / "moving/tracking.mp4").stat().st_size
    print(f"Demo media: {total:,} bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sources", nargs="?", type=Path, help="Use a long_edit.py directory instead of the bundled recordings")
    generate(parser.parse_args().sources)
