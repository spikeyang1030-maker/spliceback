"""Check a silent portrait export against the moving wide demo's original takes.

python -B scripts/verify_reframe.py .cache/wide-demo whole.mp4
python -B scripts/verify_reframe.py .cache/wide-demo shot.mp4 --shot

The second shot pans from x=540 to x=720. Frame numbers refer to the full
zero-based timeline even when checking the second shot by itself.
"""

import argparse
from fractions import Fraction
from itertools import islice
import json
from pathlib import Path

import av
import numpy as np

FPS, COUNT = 24, 240
STEP = Fraction(1, FPS)
WIDE, PORTRAIT = (1280, 720), (360, 640)
CROP = 404
IN, OUT = 55, 118
MAX_MAE = 8  # Mean absolute 8-bit luma error per frame, specific to this demo.


def pictures(path, count, size):
    with av.open(str(path)) as movie:
        if ("mp4" not in movie.format.name.split(",") or len(movie.streams) != 1
                or len(movie.streams.video) != 1):
            raise ValueError(f"{path}: expected one video track in a silent MP4")
        video = movie.streams.video[0]
        if (video.codec_context.name != "h264" or video.average_rate != FPS
                or video.sample_aspect_ratio not in (None, 0, 1) or video.start_time != 0
                or video.frames != count or video.duration is None
                or video.duration * video.time_base != count * STEP):
            raise ValueError(f"{path}: expected {count} square-pixel H.264 frames at {FPS} fps from zero")
        n = 0
        for frame in movie.decode(video):
            if (frame.is_corrupt or frame.rotation or frame.format.name != "yuv420p"
                    or (frame.width, frame.height) != size or frame.pts is None
                    or frame.pts * frame.time_base != n * STEP or frame.duration * frame.time_base != STEP):
                raise ValueError(f"{path}: invalid picture, timestamp or duration at frame {n}")
            yield frame.to_ndarray()[:size[1]].copy()
            n += 1
        if n != count:
            raise ValueError(f"{path}: decoded {n} pictures, expected {count}")


def crop(y, x):
    # Slice luma directly so 4:2:0 chroma alignment cannot round odd offsets down.
    frame = av.VideoFrame.from_ndarray(y[:, x:x+CROP].copy(), format="gray")
    return frame.reformat(*PORTRAIT, interpolation="BILINEAR").to_ndarray().astype(np.float32)


def check(root, movie, shot):
    plan = json.loads((root / "moving/manifest.json").read_bytes())
    cuts = plan["cuts"]
    positions = plan["profiles"]["offset"]["xByFrame"]
    if (plan["fps"] != FPS or plan["frames"] != COUNT or not plan["endExclusive"]
            or tuple(plan["sourceSize"]) != WIDE or tuple(plan["outputSize"]) != PORTRAIT
            or plan["crop"] != dict(width=CROP, height=WIDE[1], y=0)
            or [c["start"] for c in cuts] != [0, IN, OUT, 185]
            or [c["end"] for c in cuts] != [IN, OUT, 185, COUNT]
            or len(positions) != COUNT or any(type(x) is not int or not 0 < x < WIDE[0]-CROP for x in positions)):
        raise ValueError("Expected the four-shot moving wide demo")
    # Both endpoints are included. Match Math.round for positive source pixels.
    span = OUT - IN - 1
    positions[IN:OUT] = [540 + (180 * i + span // 2) // span for i in range(span + 1)]
    count = OUT - IN if shot else COUNT
    output = pictures(movie, count, PORTRAIT)
    # Only the changed shot has different framing from the old portrait.
    portrait = islice(pictures(root / "moving/tracking.mp4", COUNT, PORTRAIT), IN, OUT)
    old_margins = []
    for cut in cuts[1:2] if shot else cuts:
        name, first = cut["source"], cut["sourceStart"]
        start, end = cut["start"], cut["end"]
        if (Path(name).name != name or name not in plan["sources"]
                or not 0 < first < plan["sourceFrames"][name] - (end - start)):
            raise ValueError(f"Invalid source range at frame {start}")
        # Include both adjacent source frames even at the edit points.
        wide = pictures(root / "takes" / name, plan["sourceFrames"][name], WIDE)
        source = islice(wide, first - 1, first + end - start + 1)
        before, current = next(source), next(source)
        errors, temporal, spatial = [], [], []
        for i in range(start, end):
            frame = next(output, None)
            if frame is None:
                raise ValueError(f"Missing output at timeline frame {i}")
            actual = frame.astype(np.float32)
            k, x = first + i - start, positions[i]
            after = next(source)
            expected = crop(current, x)
            error = np.abs(actual - expected).mean()
            label = f"Frame {i} ({name} frame {k}, x={x})"
            # Hold framing fixed when testing time, and time fixed when testing framing.
            near = min(np.abs(actual - crop(y, x)).mean() for y in (before, after))
            side = min(np.abs(actual - crop(current, j)).mean() for j in (x - 1, x + 1))
            if IN <= i < OUT:
                old = np.abs(actual - next(portrait)).mean()
                if old <= error:
                    raise ValueError(f"{label}: the original portrait fits as well or better than the new crop")
                old_margins.append(old - error)
            if near <= error or side <= error or error > MAX_MAE:
                raise ValueError(f"{label}: luma MAE {error:.3f} (limit {MAX_MAE}), "
                                 f"adjacent frame {near:.3f}, adjacent crop {side:.3f}")
            errors.append(error)
            temporal.append(near - error)
            spatial.append(side - error)
            before, current = current, after
        print(f"[{start},{end}) {name} from {first}, x={positions[start]}..{positions[end-1]}: "
              f"max MAE {max(errors):.3f}, minimum frame/crop margins {min(temporal):.3f}/{min(spatial):.3f}")
    if next(output, None) is not None:
        raise ValueError("Extra frames outside the selection")
    print(f"Minimum MAE margin over the old portrait on the changed shot: {min(old_margins):.3f}")
    print(f"Verified {count} silent H.264 frames, 360x640 at {FPS} fps, exact timestamps and durations.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("fixture", type=Path)
    parser.add_argument("movie", type=Path)
    parser.add_argument("--shot", action="store_true", help="Check the second shot alone")
    args = parser.parse_args()
    try:
        check(args.fixture, args.movie, args.shot)
    except (ValueError, OSError, av.FFmpegError) as exc:
        parser.error(str(exc))
