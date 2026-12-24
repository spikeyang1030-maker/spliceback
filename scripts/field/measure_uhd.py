"""Test UHD recovery offline with four 1080p recordings tiled without scaling."""

from contextlib import ExitStack
from itertools import islice
from pathlib import Path
import subprocess
from tempfile import mkdtemp

import av
import numpy as np

import build
from check_motion import ROOT, check_export, moving
import long_edit
import validation

PROFILE = (3840, 2160, 17)
CUTS = [
    dict(source="four-a.mp4", start=0, end=48, sourceStart=12, x=955, dx=17),
    dict(source="four-b.mp4", start=48, end=96, sourceStart=17, x=2626, dx=-19),
]


def mosaic(paths, start):
    # Use consecutive frames retimed to 30 fps. Tile each 4:2:0 plane
    # independently, skipping padding and preserving individual columns.
    with ExitStack() as stack:
        inputs = [stack.enter_context(av.open(path)) for path in paths]
        readers = [islice(src.decode(long_edit.video(src)), start, start + 78) for src in inputs]
        for frames in zip(*readers, strict=True):
            if any((f.width, f.height, f.format.name) != (1920, 1080, "yuv420p") or f.is_corrupt for f in frames):
                raise ValueError("Expected four undamaged 1080p pictures")
            data = np.empty((3240, 3840), np.uint8)
            planes = data[:2160], data[2160:2700].reshape(1080, 1920), data[2700:].reshape(1080, 1920)
            for index, plane in enumerate(planes):
                height, width = plane.shape[0] // 2, plane.shape[1] // 2
                for i, frame in enumerate(frames):
                    channel = frame.planes[index]
                    image = np.frombuffer(channel, np.uint8).reshape(-1, channel.line_size)
                    x, y = i % 2 * width, i // 2 * height
                    plane[y:y+height, x:x+width] = image[:height, :width]
            yield av.VideoFrame.from_ndarray(data, format="yuv420p")


def main():
    paths = validation.originals(validation.OUTPUT / "originals", offline=True)
    paths.update({name: build.fetch(name, offline=True) for name in ("forest", "ocean")})
    output = Path(mkdtemp(prefix="uhd-", dir=ROOT / ".cache"))
    print(output, flush=True)
    layouts = [("forest", "skyline", "takeoff", "ocean"), ("skyline", "ocean", "forest", "takeoff")]
    for i, (cut, order) in enumerate(zip(CUTS, layouts, strict=True)):
        frames = mosaic([paths[name] for name in order], 95*i)
        long_edit.encode(output / cut["source"], frames, PROFILE, 78, fps=30)
    validation.write_json(output / "cuts.json", CUTS)
    long_edit.encode(output / "moving.mp4", moving(output, CUTS, 2160, 30), (1080, 1920, 19), 96, fps=30)
    subprocess.run(["node", ROOT / "scripts" / "verify_motion.mjs", output, "1080",
                    "--local", "--uhd", "--rate=30"], cwd=ROOT, timeout=180, check=True)
    check_export(output, CUTS, PROFILE, 30)


if __name__ == "__main__":
    main()
