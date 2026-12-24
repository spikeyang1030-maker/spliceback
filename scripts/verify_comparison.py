"""Decode and check a downloaded comparison against the moving wide demo.

python scripts/verify_comparison.py .cache/wide-demo comparison.html [--shot 1]
Shot indices are zero-based. Omit --shot to check the entire edit.
"""

import argparse
import base64
from fractions import Fraction
from io import BytesIO
import json
from pathlib import Path
import re

import av
import numpy as np

FPS, COUNT = 24, 240
STEP = Fraction(1, FPS)
LEFT, RIGHT, HEIGHT = 640, 202, 360
MAX_MAE = 8  # Per panel, per frame, in 8-bit luma levels for this fixture.


def unique(pairs):
    fields = dict(pairs)
    if len(fields) != len(pairs):
        raise ValueError("Duplicate timing field")
    return fields


def unpack(path, plan, cuts):
    page = path.read_text(encoding="utf-8")
    scripts = re.findall(r'<script type="application/json" id="timing">(.*?)</script>', page, re.S)
    video = re.search(r'<video id="film" muted playsinline preload="auto" hidden '
                      r'src="data:video/mp4;base64,([A-Za-z0-9+/=]+)"></video>', page)
    if (len(scripts) != 1 or not video or page.count(";base64,") != 1
            or page.count("<video") != 1 or page.count('type="application/json"') != 1):
        raise ValueError("Expected a single timing record and a single embedded silent MP4")
    text = (page[:video.start()] + page[video.end():]).lower()
    if (re.search(r"\.mp4\b|\.spliceback\.json|file:|\b[a-z]:[\\/]|/(users|home)/", text)
            or any(key in text for key in ("sourceid", "sourcestart", "filename", "fingerprints"))):
        raise ValueError("Unexpected project details or local path in HTML")

    timing = json.loads(scripts[0], object_pairs_hook=unique)
    if (not isinstance(timing, dict) or timing.keys() != {"offsets", "cuts", "fps", "zh"}
            or type(timing["zh"]) is not bool or type(timing["fps"]) is not int or timing["fps"] != FPS):
        raise ValueError("Unexpected timing fields, language flag or frame rate")
    start, end = cuts[0]["start"], cuts[-1]["end"]
    positions = plan["profiles"]["offset"]["xByFrame"][start:end]
    # Match Math.round on positive values, including odd source pixels.
    width = plan["sourceSize"][0]
    offsets = [min(LEFT - RIGHT, max(0, (LEFT * x + width // 2) // width)) for x in positions]
    for field, expected in (("offsets", offsets), ("cuts", [c["start"] - start for c in cuts])):
        values = timing[field]
        if values != expected or any(type(x) is not int for x in values):
            raise ValueError(f"Wrong {field} for selected range [{start}, {end})")
    payload = base64.b64decode(video[1], validate=True)
    if any(name.encode() in payload for name in [*plan["sources"], "tracking.mp4"]):
        raise ValueError("Unexpected input filename in MP4")
    return BytesIO(payload)


def metadata(tags):
    # Allow only muxer-generated tags, including those used by PyAV test encodes.
    allowed = {
        "major_brand": "isom", "minor_version": "512", "compatible_brands": "isom(iso2)?avc1mp41",
        "creation_time": r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z",
        "language": "und", "handler_name": "(Mediabunny)?VideoHandler",
        "encoder": r"(Mediabunny v|Lavf|Lavc)[\d.]+( libx264)?",
    }
    for key, value in tags.items():
        if key not in allowed or not re.fullmatch(allowed[key], value):
            raise ValueError(f"Unexpected MP4 metadata in {key}")


def frames(source, count, size, width):
    with av.open(source) as movie:
        if ("mp4" not in movie.format.name.split(",") or len(movie.streams) != 1
                or len(movie.streams.video) != 1):
            raise ValueError("Expected a silent MP4 with exactly one video track")
        video = movie.streams.video[0]
        if isinstance(source, BytesIO):
            metadata(movie.metadata)
            metadata(video.metadata)
        if (video.codec_context.name != "h264" or video.average_rate != FPS
                or video.frames != count or video.start_time != 0 or video.sample_aspect_ratio not in (0, 1, None)
                or video.duration is None or video.duration * video.time_base != count * STEP):
            raise ValueError(f"Expected {count} square-pixel AVC frames at {FPS} fps from zero")
        n = 0
        for frame in movie.decode(video):
            if (frame.is_corrupt or frame.rotation or (frame.width, frame.height) != size
                    or frame.format.name != "yuv420p" or frame.pts is None or frame.pts * frame.time_base != n * STEP
                    or frame.duration * frame.time_base != STEP):
                raise ValueError(f"Invalid picture or timing at frame {n}")
            resized = frame.reformat(width=width, height=HEIGHT, interpolation="BICUBIC")
            yield resized.to_ndarray()[:HEIGHT].copy()
            n += 1
        if n != count:
            raise ValueError(f"Decoded {n} frames, expected {count}")


def compare(label, index, actual, pictures, target):
    panel = actual.astype(np.int16)
    error = np.abs(panel - pictures[target]).mean()
    if error > MAX_MAE:
        raise ValueError(f"{label} frame {index}: luma MAE {error:.3f} exceeds {MAX_MAE}")
    for neighbor in (target - 1, target + 1):
        if 0 <= neighbor < len(pictures) and np.abs(panel - pictures[neighbor]).mean() <= error:
            raise ValueError(f"{label} frame {index}: neighbor {neighbor} fits as well or better than {target}")
    return error


def check(root, page, shot):
    plan = json.loads((root / "moving/manifest.json").read_bytes())
    cuts = plan["cuts"]
    positions = plan["profiles"]["offset"]["xByFrame"]
    if (plan["fps"] != FPS or plan["frames"] != COUNT or plan["sourceSize"] != [1280, 720]
            or len(positions) != COUNT or [c["start"] for c in cuts] != [0, 55, 118, 185]
            or [c["end"] for c in cuts] != [55, 118, 185, COUNT]):
        raise ValueError("Expected the moving wide demo")
    if shot is not None:
        if not 0 <= shot < len(cuts):
            raise ValueError("Shot index out of range")
        cuts = [cuts[shot]]
    movie = unpack(page, plan, cuts)
    count = cuts[-1]["end"] - cuts[0]["start"]
    output = frames(movie, count, (LEFT + RIGHT, HEIGHT), LEFT + RIGHT)
    portrait = list(frames(root / "moving/tracking.mp4", COUNT, (360, 640), RIGHT))
    left, right = [], []
    for cut in cuts:
        name = cut["source"]
        if Path(name).name != name or name not in plan["sources"]:
            raise ValueError("Invalid source filename")
        # Include neighbors outside the selected shot at both edit points.
        wide = list(frames(root / "takes" / name, plan["sourceFrames"][name], (1280, 720), LEFT))
        shot_start = len(right)
        crop_errors = []
        for i in range(cut["start"], cut["end"]):
            actual = next(output, None)
            if actual is None:
                raise ValueError(f"Missing frame {i}")
            target = cut["sourceStart"] + i - cut["start"]
            left.append(compare("Landscape", i, actual[:, :LEFT], wide, target))
            right.append(compare("Portrait", i, actual[:, LEFT:], portrait, i))
            # A fresh crop can also beat the neighbors. Test the actual portrait
            # against that alternative over each shot, allowing for half pixels.
            x, half = divmod(positions[i], 2)
            crop = wide[target][:, x:x + RIGHT].astype(np.float32)
            if half:
                crop = (crop + wide[target][:, x+1:x+1+RIGHT]) / 2
            crop_errors.append(np.abs(actual[:, LEFT:] - crop).mean())
        if np.mean(crop_errors) <= np.mean(right[shot_start:]):
            raise ValueError(f"Shot at {cut['start']}: fresh landscape crop fits as well as the vertical edit")
    if next(output, None) is not None:
        raise ValueError("Unexpected frames outside the selection")
    print(f"Verified {count} silent AVC frames at {LEFT + RIGHT}x{HEIGHT}, {FPS} fps across {len(cuts)} shot(s).")
    for label, errors in (("Landscape", left), ("Portrait", right)):
        print(f"{label}: all closer than neighbors, luma MAE {np.mean(errors):.3f}, max {max(errors):.3f}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("fixture", type=Path)
    parser.add_argument("html", type=Path)
    parser.add_argument("--shot", type=int)
    args = parser.parse_args()
    try:
        check(args.fixture, args.html, args.shot)
    except (ValueError, OSError, av.FFmpegError) as exc:
        parser.error(str(exc))
