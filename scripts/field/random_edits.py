"""Build 16 pairs of random hard-cut edits from the local field fixtures."""

import argparse
from fractions import Fraction
import json
import random

import av

from build import CACHE as FIELD, FPS, SECONDS, encode

OUTPUT = FIELD.parent / "random"
# Preserve the input order used for the original seeded draw.
SOURCES = ["geese.mp4", "forest.mp4", "ocean.mp4"]
SOURCE_FRAMES = SECONDS * FPS
PROFILES = {"normal": (640, 360, 24), "proxy": (426, 240, 32)}


def plan(rng):
    # Use each source twice. Split two runs at random into same-source jumps.
    order = SOURCES * 2
    while True:
        rng.shuffle(order)
        if all(a != b for a, b in zip(order, order[1:])):
            break
    jumps = rng.sample(range(len(order)), 2)
    cuts = []
    cursor = 0
    for run, source in enumerate(order):
        previous_out = None
        for _ in range(2 if run in jumps else 1):
            length = rng.randint(10, 60)
            # Exclude a seamless continuation, which would have no real cut.
            start = rng.choice([i for i in range(SOURCE_FRAMES - length + 1) if i != previous_out])
            cuts.append({
                "source": source, "start": cursor, "end": cursor + length, "sourceStart": start,
            })
            previous_out = start + length
            cursor += length
    return {"sources": rng.sample(SOURCES, len(SOURCES)), "cuts": cuts}


def load(name):
    path = FIELD / name
    if not path.is_file():
        raise FileNotFoundError(f"Missing {path}. Run python scripts/field/build.py first.")
    with av.open(str(path)) as src:
        frames = list(src.decode(video=0))
        times = [f.pts * f.time_base for f in frames]
        if times != [Fraction(i, FPS) for i in range(SOURCE_FRAMES)]:
            raise ValueError(f"Unexpected timing in {path.name}")
        return frames


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=432079, help="Random seed (default 432079)")
    args = parser.parse_args()
    rng = random.Random(args.seed)
    edits = {f"edit-{i:02d}": plan(rng) for i in range(1, 17)}
    sources = {name: load(name) for name in SOURCES}
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for name, edit in edits.items():
        frames = []
        for cut in edit["cuts"]:
            start = cut["sourceStart"]
            length = cut["end"] - cut["start"]
            frames.extend(sources[cut["source"]][start:start + length])
        # Both encodes start from the same source frames, including the proxy.
        for profile, (width, height, crf) in PROFILES.items():
            path = OUTPUT / f"{name}-{profile}.mp4"
            encode(path, frames, edit["cuts"][-1]["end"], crf, size=(width, height))
    manifest = {
        "seed": args.seed, "fps": FPS, "sourceFrames": SOURCE_FRAMES,
        "profiles": PROFILES, "edits": edits,
    }
    (OUTPUT / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"Generated {len(edits)} pairs with seed {args.seed}")


if __name__ == "__main__":
    main()
