"""Build 12 paired edits from six CC0 recordings in .cache/validation."""

import argparse
import hashlib
import json
from pathlib import Path
import random
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import av

from build import FPS, SECONDS, encode, sample

HERE = Path(__file__).resolve().parent
OUTPUT = HERE.parents[1] / ".cache" / "validation"
SOURCES = json.loads((HERE / "sources.json").read_text(encoding="utf-8"))
# The draw order is part of the experiment, independent of JSON key order.
NAMES = ["station", "clock", "skyline", "takeoff", "turbines", "candle"]
FILES = [name + ".mp4" for name in NAMES]
LENGTH = FPS * SECONDS
PROFILES = {"normal": (640, 360, 24), "proxy": (426, 240, 32)}
SEED = 517943


def download(source):
    url = source["download"]
    print(f"Downloading {url} ({source['bytes']:,} bytes)", flush=True)
    request = Request(url, headers={"User-Agent": "SpliceBack/0.1 (optional video validation)"})
    for attempt in range(3):
        try:
            with urlopen(request, timeout=45) as response:
                return response.read(source["bytes"] + 1)
        except HTTPError as error:
            if error.code != 429 or attempt == 2:
                raise
            wait = error.headers.get("Retry-After")
            if wait and not wait.isdecimal():
                raise
            delay = max(int(wait or 0), 10 * (attempt + 1))
            print(f"Rate limited. Retrying in {delay} seconds.", flush=True)
            time.sleep(delay)


def originals(folder, offline):
    folder.mkdir(parents=True, exist_ok=True)
    paths = {}
    for name in NAMES:
        source = SOURCES[name]
        path = folder / (name + ".webm")
        if path.is_file():
            data = path.read_bytes()
        elif offline:
            raise FileNotFoundError(f"Offline mode requires {path}")
        else:
            data = download(source)
        if len(data) != source["bytes"] or hashlib.sha256(data).hexdigest() != source["sha256"]:
            raise ValueError(f"Unexpected size or SHA-256 digest for {path.name}")
        if not path.exists():
            path.write_bytes(data)
        paths[name] = path
    return paths


def draw():
    rng = random.Random(SEED)
    edits = {}
    # Each round pairs the six sources into three sets of two jump cuts.
    for _ in range(4):
        pairs = rng.sample(FILES, len(FILES))
        for i in range(0, len(FILES), 2):
            jumps = pairs[i:i + 2]
            cuts = []
            cursor = 0
            for source in rng.sample(FILES, len(FILES)):
                previous_out = None
                for _ in range(2 if source in jumps else 1):
                    length = rng.randint(10, 60)
                    # Exclude an uninterrupted continuation of the prior shot.
                    start = rng.choice([j for j in range(LENGTH - length + 1) if j != previous_out])
                    cuts.append({
                        "source": source, "start": cursor, "end": cursor + length, "sourceStart": start,
                    })
                    previous_out = start + length
                    cursor += length
            edits[f"edit-{len(edits) + 1:02d}"] = {
                "sources": rng.sample(FILES, len(FILES)), "cuts": cuts,
            }
    return edits


def write_json(path, value):
    path.write_text(json.dumps(value, indent=2) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", action="store_true", help="Require all six cached WebMs")
    parser.add_argument("--output", type=Path, default=OUTPUT, help="Media and manifest directory")
    args = parser.parse_args()
    output = args.output.resolve()
    paths = originals(output / "originals", args.offline)
    edits = draw()
    sources = {}
    for name, path in paths.items():
        filename = name + ".mp4"
        encode(output / filename, sample(path), LENGTH, crf=19)
        with av.open(str(output / filename)) as src:
            sources[filename] = list(src.decode(video=0))

    for name, edit in edits.items():
        sequence = []
        for cut in edit["cuts"]:
            start = cut["sourceStart"]
            length = cut["end"] - cut["start"]
            sequence.extend(sources[cut["source"]][start:start + length])
        for profile, (width, height, crf) in PROFILES.items():
            reference = f"{name}-{profile}.mp4"
            encode(output / reference, sequence, edit["cuts"][-1]["end"], crf, size=(width, height))
            write_json(output / f"{name}-{profile}.json", {"reference": reference, "fps": FPS, **edit})
    write_json(output / "manifest.json", {
        "seed": SEED, "fps": FPS, "sourceFrames": LENGTH, "profiles": PROFILES, "edits": edits,
    })
    print(f"Generated {len(edits)} pairs with seed {SEED}")


if __name__ == "__main__":
    main()
