"""Exercise moving crops in offline Chrome using two silent road-trip clips."""
from itertools import islice
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

import av

import long_edit
import portrait
from validation import write_json

ROOT = portrait.ROOT

# Use even crop offsets on one shot and odd offsets on the other.
CUTS = [
    dict(source="mesa.mp4", start=0, end=48, sourceStart=24, x=342, dx=4),
    dict(source="alpine.mp4", start=48, end=96, sourceStart=82, x=551, dx=-4),
]


def moving(output):
    for cut in CUTS:
        frames = long_edit.assemble(output, [cut])
        graph = av.filter.Graph()
        for i, frame in enumerate(frames):
            if i == 0:
                # n counts from zero in each shot. exact=1 keeps odd x positions.
                expr = f"404:720:{cut['x']}+({cut['dx']})*n:0:exact=1"
                graph.link_nodes(graph.add_buffer(template=frame), graph.add("crop", expr),
                                 graph.add("buffersink"))
                graph.configure()
            graph.push(frame)
            yield graph.pull()


def check(output):
    for cut in CUTS:
        name = cut["source"]
        with av.open(ROOT / "demo" / name) as src:
            long_edit.encode(output / name, islice(src.decode(video=0), 144), long_edit.SOURCE, 144)
    long_edit.encode(output / "moving.mp4", moving(output), portrait.PROFILE, CUTS[-1]["end"])
    write_json(output / "cuts.json", CUTS)
    subprocess.run(["node", ROOT / "scripts" / "verify_motion.mjs", output], check=True, cwd=ROOT, timeout=120)


if __name__ == "__main__":
    with TemporaryDirectory() as tmp:
        check(Path(tmp))
