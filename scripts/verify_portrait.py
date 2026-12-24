"""Check a silent landscape MP4 against the original cuts behind a portrait fixture.

Use the long_edit.py output directory, portrait fixture directory and downloaded
movie, in that order. All frame numbers in the JSON report are zero-based.
"""

import argparse
from fractions import Fraction
import json
from pathlib import Path

import av
import numpy as np

WIDTH, HEIGHT, FPS = 1280, 720, 24
STEP = Fraction(1, FPS)
# Fixture-specific ceiling on mean absolute 8-bit luma error per frame and region.
MAX_MAE = 12
# In the matching 4,320-frame long_edit normal encode, compression alone
# sometimes favors a neighbor (minimum neighbor/target MAE ratio 0.740).
# Report every such frame, but fail only on a clear win for the neighbor.
NEIGHBOR_RATIO = 2 / 3


class Errors:
    def __init__(self):
        self.frames = self.pixels = self.total = 0
        self.worst = (-1, -1)

    def add(self, total, width, index):
        if width:
            self.frames += 1
            self.pixels += width * HEIGHT
            self.total += total
            self.worst = max(self.worst, (total / (width * HEIGHT), index))

    def report(self):
        if self.frames:
            return dict(frames=self.frames, pixels=self.pixels, mae=round(self.total / self.pixels, 4),
                        worstFrameMAE=round(self.worst[0], 4), worstFrame=self.worst[1])


def pictures(path, count, start=0):
    with av.open(str(path)) as media:
        if ("mp4" not in media.format.name.split(",") or len(media.streams) != 1
                or len(media.streams.video) != 1):
            raise ValueError(f"{path}: expected a silent MP4 with one video track")
        stream = media.streams.video[0]
        if (stream.codec_context.name != "h264" or stream.sample_aspect_ratio not in (0, 1, None)
                or stream.average_rate != FPS or stream.start_time != 0 or stream.frames != count
                or stream.duration is None or stream.duration * stream.time_base != count * STEP):
            raise ValueError(f"{path}: expected {count} H.264 frames at {FPS} fps starting at zero")
        if start:
            media.seek(int(start * STEP / stream.time_base), stream=stream)
        i = start
        for frame in media.decode(stream):
            if (frame.pts is None or frame.is_corrupt or frame.rotation or frame.format.name != "yuv420p"
                    or (frame.width, frame.height) != (WIDTH, HEIGHT)):
                raise ValueError(f"{path}: invalid picture at frame {i}")
            time = frame.pts * frame.time_base
            if start and time < start * STEP:
                continue
            if time != i * STEP or frame.duration * frame.time_base != STEP:
                raise ValueError(f"{path}: unexpected timestamp or duration at frame {i}")
            plane = frame.planes[0]
            y = np.frombuffer(plane, dtype=np.uint8).reshape(-1, plane.line_size)
            yield y[:HEIGHT, :WIDTH].astype(np.int16)
            i += 1
        if i != count:
            raise ValueError(f"{path}: decoded through frame {i - 1}, expected {count} frames")


def originals(path, count, first, length):
    # Include the source frames just outside the cut to test both edit points.
    frames = pictures(path, count, max(0, first - 1))
    before = next(frames) if first else None
    current = next(frames)
    for _ in range(length):
        after = next(frames, None)
        yield before, current, after
        before, current = current, after


def check(sources, fixture, movie):
    plan = json.loads((fixture / "manifest.json").read_text(encoding="utf-8"))
    crop = plan["crop"]
    if (plan["fps"] != FPS or plan["sourceSize"] != [WIDTH, HEIGHT] or not plan["endExclusive"]
            or crop["y"] != 0 or crop["height"] != HEIGHT or not 0 < crop["width"] < WIDTH):
        raise ValueError("Unsupported portrait fixture")
    output = pictures(movie, plan["frames"])
    errors = {name: Errors() for name in ("all", "visible", "outside", "left", "right")}
    closer, wrong, ties, cuts = [], [], [], []
    i = 0
    profile = plan["profiles"]["offset"]
    path = profile.get("xByFrame")
    if path is not None and len(path) != plan["frames"]:
        raise ValueError("Moving crop path length mismatch")
    for cut, x in zip(plan["cuts"], profile["xByCut"], strict=True):
        name, first = cut["source"], cut["sourceStart"]
        count = plan["sourceFrames"][name]
        length = cut["end"] - cut["start"]
        right = x + crop["width"]
        if (Path(name).name != name or not name.endswith(".mp4") or i != cut["start"] or length <= 0
                or not 0 <= first <= count - length or not 0 <= x < right <= WIDTH):
            raise ValueError(f"Invalid cut or crop at {i}: {cut}, x={x}")
        shot = Errors()
        for before, expected, after in originals(sources / name, count, first, length):
            if path is not None:
                x = path[i]
                if type(x) is not int or not 0 <= x <= WIDTH - crop["width"]:
                    raise ValueError(f"Invalid moving crop at {i}")
                right = x + crop["width"]
            actual = next(output, None)
            if actual is None:
                raise ValueError(f"Missing output frame {i}")
            # A 1280x720 plane of absolute 8-bit errors sums to less than 2**31.
            diff = np.abs(actual - expected)
            left_sum = int(diff[:, :x].sum(dtype=np.int32))
            middle = int(diff[:, x:right].sum(dtype=np.int32))
            right_sum = int(diff[:, right:].sum(dtype=np.int32))
            total = left_sum + middle + right_sum
            shot.add(total, WIDTH, i)
            errors["all"].add(total, WIDTH, i)
            errors["visible"].add(middle, crop["width"], i)
            errors["outside"].add(left_sum + right_sum, WIDTH - crop["width"], i)
            errors["left"].add(left_sum, x, i)
            errors["right"].add(right_sum, WIDTH - right, i)
            best = min(int(np.abs(actual - alt).sum(dtype=np.int32))
                       for alt in (before, after) if alt is not None)
            if best < total:
                closer.append(i)
                if best < NEIGHBOR_RATIO * total:
                    wrong.append(i)
            elif best == total:
                ties.append(i)
            i += 1
        cuts.append({**cut, **shot.report()})

    if not i or i != plan["frames"] or next(output, None) is not None:
        raise ValueError("Cuts do not cover the complete movie")
    print(json.dumps(dict(frames=i, fps=FPS, luma8bit={k: v.report() for k, v in errors.items()},
                          closerToNeighbor=closer, tiedWithNeighbor=ties, wrongFrames=wrong,
                          neighborRatioLimit=NEIGHBOR_RATIO, cuts=cuts), indent=2))
    failures = [f"{k} frame {v.worst[1]} MAE {v.worst[0]:.3f} > {MAX_MAE}"
                for k, v in errors.items() if v.worst[0] > MAX_MAE]
    if wrong:
        failures.append(f"{len(wrong)} frames clearly favor an adjacent source frame, first at {wrong[0]}")
    if failures:
        raise SystemExit("Movie verification failed: " + ", ".join(failures))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sources", type=Path)
    parser.add_argument("fixture", type=Path)
    parser.add_argument("movie", type=Path)
    args = parser.parse_args()
    check(args.sources, args.fixture, args.movie)
