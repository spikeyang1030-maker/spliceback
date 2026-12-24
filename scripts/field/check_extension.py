"""Check every frame of the two Wide editor downloads against the bundled takes."""
import argparse
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile

import av
import numpy as np

import long_edit


def luma(frame):
    y = frame.planes[0]
    return np.frombuffer(y, dtype=np.uint8).reshape(frame.height, y.line_size)[:, :frame.width].astype(np.int16)


def check(name, first):
    path = Path(".cache/wide-demo") / (name + ".mp4")
    long_edit.verify(path, 288, (1280, 720), fps=24)
    plan = [
        {"start": start, "end": end, "source": take + ".mp4", "sourceStart": at}
        for start, end, take, at in [
            (0, 55, "skyline", 8), (55, 166, "geese", first),
            (166, 233, "station", 9), (233, 288, "skyline", 127),
        ]
    ]
    takes = Path("docs/reveal/takes")
    expected = long_edit.assemble(takes, plan, fps=24)
    errors = []
    with av.open(str(path)) as movie:
        for n, (actual, wanted) in enumerate(zip(movie.decode(video=0), expected, strict=True)):
            a, b = luma(actual), luma(wanted)
            error = np.abs(a-b).mean()
            if error > 7:
                raise ValueError(f"{name} frame {n} luma MAE {error:.3f}")
            errors.append(error)
            if n in (55, 165):
                # A loose pixel threshold alone could accept the adjacent frame.
                at = first + n - 55
                neighbors = [{"source": "geese.mp4", "sourceStart": at-1, "start": 0, "end": 3}]
                distances = [np.abs(a-luma(f)).mean() for f in long_edit.assemble(takes, neighbors, fps=24)]
                if not distances[1] < min(distances[0], distances[2]):
                    raise ValueError(f"{name} expected geese frame {at}, adjacent errors {distances}")
                print(f"{name} frame {n} matches geese {at}, MAE (prev, target, next) {np.round(distances, 3)}")
    print(f"{name} {len(errors)} frames, mean luma MAE {np.mean(errors):.3f}, worst {max(errors):.3f}")


def render_bundle(melt):
    binary = shutil.which(melt)
    if not binary:
        raise SystemExit("Set the path to the MLT renderer with --melt.")
    base = Path(".cache/wide-demo")
    with TemporaryDirectory(dir=base) as temp, ZipFile(base / "SpliceBack-timeline.zip") as archive:
        folder = Path(temp)
        # Both projects must work without the finished video or a saved review.
        for name in ["skyline.mp4", "station.mp4", "geese.mp4", "portrait.mlt", "wide.mlt"]:
            archive.extract(name, folder)
        for layout, movie in [("portrait", "offset.mp4"), ("wide", "wide.mp4")]:
            output = layout + ".mkv"
            subprocess.run([str(Path(binary).resolve()), "-silent", layout + ".mlt",
                            "-consumer", "avformat:" + output, "vcodec=ffv1", "pix_fmt=yuv420p",
                            "an=1", "real_time=-1", "threads=2"], cwd=folder, check=True, timeout=90)
            errors = []
            with av.open(str(folder / output)) as actual, av.open(str(base / movie)) as reference:
                pairs = zip(actual.decode(video=0), reference.decode(video=0), strict=True)
                for i, (frame, target) in enumerate(pairs):
                    if frame.is_corrupt or abs(frame.time - i / 24) > .001:
                        raise ValueError(f"{layout} invalid output frame {i}")
                    errors.append(np.abs(luma(frame) - luma(target)).mean())
            if len(errors) != 240 or max(errors) >= 6:
                raise ValueError(f"{layout} MLT, {len(errors)} frames, worst MAE {max(errors):.3f}")
            print(f"{layout} MLT, {len(errors)} frames, mean MAE {np.mean(errors):.3f}, worst {max(errors):.3f}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--melt", help="Also render both projects using this MLT executable")
    args = parser.parse_args()
    check("earlier", 4)
    check("later", 52)
    if args.melt:
        render_bundle(args.melt)
