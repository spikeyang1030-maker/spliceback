"""Prepare challenging single-video fixtures from the bundled CC0 takes."""
from pathlib import Path
import json

import av
import numpy as np

from long_edit import encode

SOURCE = Path("docs/reveal/takes")
OUT = Path(".cache/split-checks")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    targets = {}
    for name in ("station", "geese", "skyline"):
        with av.open(str(SOURCE / f"{name}.mp4")) as movie:
            frames = [f.reformat(width=640, height=360, format="yuv420p") for f in movie.decode(video=0)]
        # Four discontinuous intervals recorded with the same camera.
        order = [110, 5, 148, 54]
        shots = [frames[i:i+36] for i in order]
        path = OUT / f"{name}-jumps.mp4"
        encode(path, (frame for shot in shots for frame in shot), (640, 360, 26), 144)
        targets[path.name] = [36, 72, 108]
        if name == "geese":
            geese = frames
        if name == "station":
            station = frames

    def dissolve():
        yield from geese[:48]
        for i in range(16):
            t = (i+1)/17
            a = geese[48+i].to_ndarray(format="rgb24")
            b = station[48+i].to_ndarray(format="rgb24")
            yield av.VideoFrame.from_ndarray(np.rint(a*(1-t)+b*t).astype("uint8"), format="rgb24")
        yield from station[64:120]

    def flashes():
        for i, picture in enumerate(geese[:120]):
            if i in (30, 78, 79):
                yield av.VideoFrame.from_ndarray(np.full((360, 640, 3), 250, dtype="uint8"), format="rgb24")
            else:
                yield picture

    for name, frames in [("dissolve.mp4", dissolve()), ("flashes.mp4", flashes())]:
        encode(OUT / name, frames, (640, 360, 26), 120)
        targets[name] = []

    (OUT / "expected.json").write_text(json.dumps(targets, indent=2)+"\n", encoding="utf-8")


if __name__ == "__main__":
    main()
