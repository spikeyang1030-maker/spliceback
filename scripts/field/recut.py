"""Build a compact offline exercise from three normalized CC0 takes or check the edited movie."""
import argparse
from fractions import Fraction
from pathlib import Path
import av
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / ".cache" / "long-confirm"
DEST = ROOT / ".cache" / "cut-real"
CUTS = [("skyline", 8, 57), ("takeoff", 94, 152), ("geese", 92, 159), ("skyline", 114, 180)]
LENGTH = {"geese": 200, "skyline": 193, "takeoff": 459}
FPS = 24


def encode(output, pictures, width, height, crf):
    with av.open(str(output), "w") as container:
        video = container.add_stream("libx264", rate=FPS)
        codec = video.cctx
        codec.width, codec.height, codec.pix_fmt = width, height, "yuv420p"
        codec.options = {"preset": "medium", "crf": str(crf), "threads": "2", "g": "24"}
        for i, frame in enumerate(pictures):
            frame.pts, frame.time_base, frame.pict_type = i, Fraction(1, FPS), 0
            container.mux(video.encode(frame))
        container.mux(video.encode())


def extract(path, count, size=(1280, 720)):
    with av.open(str(path)) as media:
        assert len(media.streams) == 1 and media.streams.video[0].cctx.name == "h264"
        assert media.streams.video[0].frames == count
        for i, frame in enumerate(media.decode(video=0)):
            assert frame.pts * frame.time_base == Fraction(i, FPS)
            assert frame.duration * frame.time_base == Fraction(1, FPS)
            assert (frame.width, frame.height) == size
            yield frame
        assert i + 1 == count


def reference():
    for name, start, stop in CUTS:
        for i, frame in enumerate(extract(DEST / (name + ".mp4"), LENGTH[name])):
            if start <= i < stop:
                yield frame.reformat(width=640, height=360, format="yuv420p", interpolation="LANCZOS")


def build():
    DEST.mkdir(parents=True, exist_ok=True)
    for name, count in LENGTH.items():
        filename = name + ".mp4"
        encode(DEST / filename, extract(BASE / filename, count), 1280, 720, 26)
    encode(DEST / "crossing.mp4", reference(), 640, 360, 32)
    for frame in extract(DEST / "crossing.mp4", 240, (640, 360)):
        pass


def thumbnails(path, count):
    return np.stack([frame.reformat(width=160, height=90, format="gray", interpolation="AREA")
                     .to_ndarray().ravel() for frame in extract(path, count)]).astype(np.float64)


def verify(movie):
    labels = [(name, i) for name, length in LENGTH.items() for i in range(length)]
    expected = [(name, i) for name, start, stop in CUTS
                for i in range(start - (48 if name == "geese" else 0), stop)]
    sources = np.concatenate([thumbnails(DEST / (name + ".mp4"), length) for name, length in LENGTH.items()])
    output = thumbnails(movie, len(expected))
    distances = np.sum(sources*sources, axis=1) - 2*(output @ sources.T)
    nearest = np.argsort(distances, axis=1)[:, :2]
    for i, (best, second) in enumerate(nearest):
        assert distances[i, best] < distances[i, second] and labels[best] == expected[i], (i, labels[best], expected[i])
    print(f"{len(expected)} frames at 720p, all unique nearest thumbnails among {len(labels)} source frames.")


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run without -O to enable verification.")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", type=Path)
    args = parser.parse_args()
    if args.check:
        verify(args.check)
    else:
        build()
