"""Check a partially recovered 720p MP4 from the browser or an MLT render.

python scripts/verify_rough.py .cache/wide-demo rough.mp4 --fallback 1,2
Shot and frame numbers are zero-based. Other shots must use the original takes.
"""
import argparse
import json
from pathlib import Path

import av
import numpy as np

from verify_portrait import FPS, HEIGHT, STEP, WIDTH, originals

FRAMES = 240
CONTENT = HEIGHT * 9 // 16
EDGE = (WIDTH - CONTENT) / 2
MAX_MAE = 8


def frames(path, size):
    with av.open(path) as media:
        if len(media.streams.video) != 1 or media.streams.audio:
            raise ValueError("Expected one video track without audio")
        video = media.streams.video[0]
        if (video.average_rate != FPS or video.sample_aspect_ratio not in (None, 0, 1)
                or video.duration is None or video.duration * video.time_base != FRAMES * STEP):
            raise ValueError("Expected a 10-second, square-pixel, 24 fps video")
        for i, frame in enumerate(media.decode(video)):
            if (frame.is_corrupt or frame.rotation or (frame.width, frame.height) != size
                    or frame.pts is None or frame.pts * frame.time_base != i * STEP
                    or frame.duration * frame.time_base != STEP):
                raise ValueError(f"Invalid size or timing at frame {i}")
            yield frame.to_ndarray(format="yuv420p").astype(np.int16)


def portrait(y, block):
    # Compare the same 45x80 grid in 360x640 and 405x720 pictures. Area averages
    # allow for different scaling filters and a pixel of rounding in Shotcut.
    return y.reshape(80, block, 45, block).mean(axis=(1, 3))


def centered(picture, i):
    y = picture[:HEIGHT]
    # Both outside edges of the demo's portrait have visible detail throughout.
    active = np.flatnonzero(y.mean(axis=0) > 32)
    if not active.size or abs(active[0] - EDGE) > 2 or abs(WIDTH - active[-1] - 1 - EDGE) > 2:
        raise ValueError(f"Frame {i}: expected a centered full-height 9:16 image")
    # Leave four pixels at the transition for chroma subsampling and ringing.
    bar = round(EDGE) - 4
    chroma = picture[HEIGHT:].reshape(-1, WIDTH // 2)
    for plane, width, black in [(y, bar, 16), (chroma, bar // 2, 128)]:
        for side in (plane[:, :width], plane[:, -width:]):
            if np.abs(side - black).mean() > 1:
                raise ValueError(f"Frame {i}: non-black pillarbox")
    return portrait(y[:, active[0]:active[0] + CONTENT], 9)


def compare(actual, expected, neighbors, i):
    error = np.abs(actual - expected).mean()
    if error > MAX_MAE:
        raise ValueError(f"Frame {i}: luma MAE {error:.3f} exceeds {MAX_MAE}")
    for other in neighbors:
        if other is not None and np.abs(actual - other).mean() <= error:
            raise ValueError(f"Frame {i}: adjacent frame fits as well or better")
    return error


def check(root, movie, fallback):
    plan = json.loads((root / "manifest.json").read_text(encoding="utf-8"))
    cuts, profile = plan["cuts"], plan["profiles"]["offset"]
    if plan["fps"] != FPS or plan["frames"] != FRAMES or not fallback <= set(range(len(cuts))):
        raise ValueError("Expected the 240-frame wide demo and zero-based fallback shot indices")
    reference = [portrait(p[:640], 8) for p in frames(root / profile["reference"], (360, 640))]
    if len(reference) != FRAMES:
        raise ValueError("Incomplete portrait reference")
    output = frames(movie, (WIDTH, HEIGHT))
    cursor = 0
    for index, cut in enumerate(cuts):
        start, end = cut["start"], cut["end"]
        if start != cursor or not start < end <= FRAMES:
            raise ValueError(f"Invalid shot {index}")
        use_ref = index in fallback
        if not use_ref:
            name, x = cut["source"], profile["xByCut"][index]
            right = x + plan["crop"]["width"]
            take = originals(root / "takes" / name, plan["sourceFrames"][name], cut["sourceStart"], end-start)
        errors = []
        for i in range(start, end):
            picture = next(output, None)
            if picture is None:
                raise ValueError(f"Missing output frame {i}")
            if use_ref:
                neighbors = reference[max(0, i-1):i] + reference[i+1:i+2]
                error = compare(centered(picture, i), reference[i], neighbors, i)
            else:
                before, expected, after = next(take)
                y = picture[:HEIGHT]
                error = compare(y, expected, (before, after), i)
                diff = np.abs(y - expected)
                if max(diff[:, :x].mean(), diff[:, right:].mean()) > MAX_MAE:
                    raise ValueError(f"Frame {i}: original sides do not match")
            errors.append(error)
        print(f"Shot {index} [{start}, {end}) {'portrait' if use_ref else name}: "
              f"luma MAE {np.mean(errors):.3f}, worst {max(errors):.3f}")
        cursor = end
    if cursor != FRAMES or next(output, None) is not None:
        raise ValueError("Expected exactly 240 frames")
    print("Verified 240 frames at 1280x720, 24 fps.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("fixture", type=Path)
    parser.add_argument("movie", type=Path)
    parser.add_argument("--fallback", default="1", help="Comma-separated zero-based portrait shots")
    args = parser.parse_args()
    try:
        check(args.fixture, args.movie, {int(n) for n in args.fallback.split(",")})
    except ValueError as error:
        raise SystemExit(str(error)) from error
