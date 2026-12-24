"""Prepare a silent four-file exercise from the bundled CC0 takes. Run wide_demo.py first."""
import json
from pathlib import Path

import long_edit

BASE = Path(".cache/wide-demo")
OUT = Path(".cache/find-demo")
# Neutral camera-style filenames. The browser receives no cut list.
FILES = {"station.mp4": "MOV_0712.mp4", "geese.mp4": "MOV_0741.mp4", "skyline.mp4": "MOV_0867.mp4"}


def main():
    plan = json.loads((BASE / "manifest.json").read_bytes())
    source = Path("docs/reveal/takes")
    OUT.mkdir(parents=True, exist_ok=True)
    for take, name in FILES.items():
        # Multiples of three frames have integral millisecond durations at
        # 24 fps. Drop up to two unused tail frames to avoid edit-list rounding.
        count = plan["sourceFrames"][take] // 3 * 3
        if any(c["sourceStart"]+c["end"]-c["start"]>count for c in plan["cuts"] if c["source"]==take):
            raise ValueError("The rounded excerpt would truncate a shot")
        shot = {"source": take, "start": 0, "end": count, "sourceStart": 0}
        long_edit.encode(OUT / name, long_edit.assemble(source, [shot]), (640, 360, 26), count)
    cuts = [dict(cut, source=FILES[cut["source"]]) for cut in plan["cuts"]]
    long_edit.encode(OUT / "MOV_0820.mp4", long_edit.assemble(OUT, cuts), (640, 360, 27), plan["frames"])


if __name__ == "__main__":
    main()
