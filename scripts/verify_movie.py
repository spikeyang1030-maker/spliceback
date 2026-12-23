"""Check a silent H.264 demo export against the original takes in demo/.

Example: python scripts/verify_movie.py .cache/movie/demo.mp4 --shot 5 --extra 48
Shots are one-based. All frame numbers in the report are zero-based.
"""
import argparse
from fractions import Fraction
import json
from pathlib import Path

import av
import numpy as np

DEMO = Path(__file__).resolve().parents[1] / "demo"
PLAN = json.loads((DEMO / "manifest.json").read_text(encoding="utf-8"))
FPS = PLAN["fps"]
WIDTH, HEIGHT = 640, 360
# In the 288-frame PyAV controls (x264 CRF 24 and a BT.709 conversion),
# each plane stayed below 7.1 RMSE. The expected luma error was at most
# 34% of the nearest alternative's. Allow headroom for browser encoders.
MAX_RMSE = 12
MAX_RATIO = 0.8


def timeline(shot, extra):
    frames = []
    for number, cut in enumerate(PLAN["cuts"], 1):
        start = cut["sourceStart"]
        stop = start + cut["end"] - cut["start"]
        if number == shot:
            start -= extra
        frames.extend((cut["source"], i) for i in range(start, stop))
    return frames


def pictures(media):
    for i, frame in enumerate(media.decode(video=0)):
        where = (media.name, i)
        assert not frame.is_corrupt and frame.rotation == 0, where
        assert (frame.width, frame.height) == (WIDTH, HEIGHT), where
        assert frame.pts * frame.time_base == Fraction(i, FPS), (where, "PTS", frame.time)
        assert frame.duration * frame.time_base == Fraction(1, FPS), (where, "duration")
        yield frame.to_ndarray(format="yuv420p")


def blocks(y):
    return y.reshape(HEIGHT // 8, 8, WIDTH // 8, 8).mean(axis=(1, 3), dtype=np.float64)


def nearest_other(y, target, originals, means):
    # Squaring the mean difference of an 8x8 block gives a lower bound
    # on its mean squared error. This finds the exact closest alternative
    # at full resolution without comparing every pixel of all 504 frames.
    bounds = np.mean((means - blocks(y)) ** 2, axis=(1, 2))
    bounds[target] = np.inf
    best = np.inf
    for index in np.argsort(bounds):
        if bounds[index] >= best:
            break
        mse = np.mean((y - originals[index][:HEIGHT]) ** 2, dtype=np.float64)
        if mse < best:
            best, other = mse, index
    return other, np.sqrt(best)


def verify(media, expected):
    assert "mp4" in media.format.name.split(","), media.format.name
    assert media.metadata.get("major_brand") in {"isom", "mp41", "mp42"}, media.metadata
    assert len(media.streams) == len(media.streams.video) == 1, "Expected only one video track"
    video = media.streams.video[0]
    assert video.codec_context.name == "h264", video.codec_context.name
    assert video.sample_aspect_ratio in (None, 0, 1), video.sample_aspect_ratio
    assert video.average_rate == FPS and video.start_time == 0, (video.average_rate, video.start_time)
    assert video.frames == len(expected), (video.frames, len(expected))
    duration = Fraction(len(expected), FPS)
    assert video.duration * video.time_base == duration, (video.duration, video.time_base, duration)
    assert abs(media.duration - duration * av.time_base) <= 1, media.duration

    labels, originals = [], []
    for name in PLAN["sources"]:
        with av.open(str(DEMO / name)) as source:
            for i, picture in enumerate(pictures(source)):
                labels.append((name, i))
                originals.append(picture)
    means = np.stack([blocks(frame[:HEIGHT]) for frame in originals])
    errors, margins = [], []
    wrong = ambiguous = poor = 0
    for i, (frame, label) in enumerate(zip(pictures(media), expected, strict=True)):
        target = labels.index(label)
        actual = frame.astype(np.float32)
        squared = (actual - originals[target]) ** 2
        y = np.sqrt(squared[:HEIGHT].mean(dtype=np.float64))
        u, v = np.sqrt(squared[HEIGHT:].reshape(2, -1).mean(axis=1, dtype=np.float64))
        other, alternative = nearest_other(actual[:HEIGHT], target, originals, means)
        errors.append((y, u, v))
        margins.append(alternative - y)
        if y >= MAX_RATIO * alternative:
            if alternative < MAX_RATIO * y:
                wrong += 1
                reason = "wrong"
            else:
                ambiguous += 1
                reason = "ambiguous"
            print(f"Frame {i} {reason}: expected {label} Y RMSE {y:.3f}, "
                  f"alternative {labels[other]} {alternative:.3f}")
        if max(y, u, v) > MAX_RMSE:
            poor += 1
            print(f"Frame {i} {label} exceeds Y/U/V RMSE limit: {y:.3f}/{u:.3f}/{v:.3f}")

    print(f"{len(errors)} frames, {WIDTH}x{HEIGHT}, {FPS} fps, {float(duration):.6f} s, "
          "one H.264 track, no audio, exact frame timestamps.")
    print("Maximum Y/U/V RMSE:", "/".join(f"{x:.3f}" for x in np.max(errors, axis=0)))
    print(f"Minimum Y RMSE margin against {len(labels) - 1} alternatives: "
          f"{min(margins):.3f} at frame {np.argmin(margins)}")
    print(f"Wrong: {wrong}, ambiguous: {ambiguous}, above error limit: {poor}")
    if wrong or ambiguous or poor:
        raise SystemExit("Movie verification failed.")


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run without -O to enable verification.")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("movie", type=Path)
    parser.add_argument("--shot", type=int, choices=range(1, len(PLAN["cuts"]) + 1), default=5)
    parser.add_argument("--extra", type=int, default=0, help="Frames to add before the shot's in point")
    args = parser.parse_args()
    limit = PLAN["cuts"][args.shot - 1]["sourceStart"]
    if not 0 <= args.extra <= limit:
        parser.error(f"--extra must be between 0 and {limit} for shot {args.shot}")
    with av.open(str(args.movie)) as movie:
        verify(movie, timeline(args.shot, args.extra))
