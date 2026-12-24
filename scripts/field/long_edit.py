"""Build a 180-second edit and a proxy from nine CC0 clips under .cache/long-field."""

import argparse
from fractions import Fraction
from pathlib import Path
import random

import av

import build
import validation
from build import FPS

OUTPUT = build.CACHE.parent / "long-field"
STEP = Fraction(1, FPS)
# The order fixes the seeded draw. Check the sampled lengths independently so
# that a decoder dropping frames cannot silently produce a different edit.
SOURCE_FRAMES = {
    "station": 300, "clock": 506, "skyline": 193, "takeoff": 459,
    "turbines": 320, "candle": 605, "geese": 200, "forest": 572, "ocean": 369,
}
SOURCE = (1280, 720, 19)
PROFILES = {"normal": (1280, 720, 24), "proxy": (640, 360, 32)}
EDIT = "edit-01"


def video(src):
    stream = src.streams.video[0]
    # Threaded VP8 decoding of station.webm can yield different pixels per run.
    stream.cctx.thread_count = 1
    return stream


def sample(path):
    # Use presentation timestamps, since some WebM rates are nominal only.
    # Select the first frame at or after each tick, repeating across gaps.
    width, height, _ = SOURCE
    with av.open(str(path)) as src:
        start = None
        index = 0
        pad = None
        for frame in src.decode(video(src)):
            if frame.pts is None or frame.is_corrupt:
                raise ValueError(f"Invalid input frame in {path.name}")
            now = frame.pts * frame.time_base
            if start is None:
                start = now
            while index * STEP <= now - start:
                # Preserve the aspect ratio of the two narrower recordings.
                scaled = round(frame.width * height / frame.height / 2) * 2
                if scaled > width:
                    raise ValueError(f"Unexpected aspect ratio in {path.name}")
                resized = frame.reformat(width=scaled, height=height, format="yuv420p")
                if scaled < width:
                    if pad is None:
                        pad = av.filter.Graph()
                        pad.link_nodes(pad.add_buffer(template=resized),
                                       pad.add("pad", f"{width}:{height}:(ow-iw)/2:0"),
                                       pad.add("buffersink"))
                        pad.configure()
                    pad.push(resized)
                    resized = pad.pull()
                yield resized
                index += 1


def verify(path, count, profile, *, fps=FPS):
    step = Fraction(1, fps)
    with av.open(str(path)) as src:
        stream = video(src)
        codec = stream.cctx
        if (len(src.streams) != 1 or stream.average_rate != fps
                or (codec.width, codec.height) != profile[:2]
                or codec.name != "h264" or codec.pix_fmt != "yuv420p"):
            raise ValueError(f"Unexpected stream format in {path.name}")
        n = 0
        for frame in src.decode(stream):
            if (frame.is_corrupt or (frame.width, frame.height) != profile[:2]
                    or frame.pts * frame.time_base != n * step):
                raise ValueError(f"Invalid frame {n} in {path.name}")
            n += 1
        if not n or n != count or stream.duration * stream.time_base != count * step:
            raise ValueError(f"Unexpected duration in {path.name}: {n} vs {count}")


def encode(path, sequence, profile, expected, *, fps=FPS):
    step = Fraction(1, fps)
    width, height, crf = profile
    temp = path.with_suffix(".part.mp4")
    with av.open(str(temp), "w", options={"movflags": "+faststart"}) as dst:
        stream = dst.add_stream("libx264", rate=fps)
        stream.cctx.width, stream.cctx.height = width, height
        stream.cctx.pix_fmt = "yuv420p"
        stream.cctx.options = {
            "crf": str(crf), "preset": "veryfast", "g": str(round(fps)), "threads": "2",
        }
        count = 0
        for frame in sequence:
            frame = frame.reformat(width=width, height=height, format="yuv420p")
            frame.pts = count
            frame.time_base = step
            frame.pict_type = av.video.frame.PictureType.NONE
            dst.mux(stream.encode(frame))
            count += 1
        dst.mux(stream.encode())
    verify(temp, expected, profile, fps=fps)
    temp.replace(path)
    print(path.name, count, "frames", path.stat().st_size, "bytes", flush=True)


def plan(lengths, seed):
    rng = random.Random(seed)
    order = list(lengths) * 8
    while True:
        rng.shuffle(order)
        if all(a != b for a, b in zip(order, order[1:])):
            break
    # Paired lengths sum to 5 seconds. Shuffle before assigning to shots.
    durations = []
    for _ in range(len(order) // 2):
        n = rng.randint(FPS, 4 * FPS)
        durations.extend([n, 5 * FPS - n])
    rng.shuffle(durations)
    cuts = []
    cursor = 0
    for source, duration in zip(order, durations, strict=True):
        cuts.append({
            "source": source, "start": cursor, "end": cursor + duration,
            "sourceStart": rng.randint(0, lengths[source] - duration),
        })
        cursor += duration
    return {"sources": rng.sample(list(lengths), len(lengths)), "cuts": cuts}


def assemble(output, cuts, *, fps=FPS):
    step = Fraction(1, fps)
    # Seek to an earlier keyframe and verify every decoded PTS before reuse.
    for cut in cuts:
        with av.open(str(output / cut["source"])) as src:
            stream = video(src)
            start = cut["sourceStart"]
            stop = start + cut["end"] - cut["start"]
            src.seek(int(start * step / stream.time_base), stream=stream)
            index = start
            for frame in src.decode(stream):
                t = frame.pts * frame.time_base
                if t < start * step:
                    continue
                if t != index * step:
                    raise ValueError(f"Unexpected timestamp {t} at frame {index}: {cut}")
                yield frame
                index += 1
                if index == stop:
                    break
            if index != stop:
                raise ValueError(f"Incomplete shot: {cut}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", action="store_true", help="Require all nine cached WebMs")
    parser.add_argument("--originals", type=Path, default=validation.OUTPUT / "originals",
                        help="Cache for the six WebMs used by validation.py")
    parser.add_argument("--output", type=Path, default=OUTPUT, help="Media and manifest directory")
    parser.add_argument("--seed", type=int, default=432079, help="Edit seed (default 432079)")
    args = parser.parse_args()

    # Both loaders check byte counts and SHA-256, including for offline inputs.
    paths = validation.originals(args.originals, args.offline)
    build.CACHE.mkdir(parents=True, exist_ok=True)
    for name in build.MEDIA:
        paths[name] = build.fetch(name, args.offline)

    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    lengths = {}
    for name, count in SOURCE_FRAMES.items():
        filename = name + ".mp4"
        encode(output / filename, sample(paths[name]), SOURCE, count)
        lengths[filename] = count

    edit = plan(lengths, args.seed)
    # Decode the same cuts from the encoded sources independently for each pass.
    for name, profile in PROFILES.items():
        encode(output / f"{EDIT}-{name}.mp4", assemble(output, edit["cuts"]), profile, 180 * FPS)
    validation.write_json(output / "manifest.json", {
        "seed": args.seed, "fps": FPS, "sourceFrames": lengths,
        "profiles": PROFILES, "edits": {EDIT: edit},
    })


if __name__ == "__main__":
    main()
