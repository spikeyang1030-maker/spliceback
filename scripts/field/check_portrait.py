"""Exercise the opt-in landscape search in offline Chrome using only repository media."""

import csv
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import xml.etree.ElementTree as ET
from zipfile import ZipFile

import av
import numpy as np

import long_edit
from portrait import ROOT, render
from validation import write_json


def check_project(output, cuts):
    with ZipFile(output / "rough.zip") as package:
        if sorted(package.namelist()) != ["cuts.csv", "rough.mlt"]:
            raise ValueError("Custom project must not include the user's media")
        rows = csv.DictReader(package.read("cuts.csv").decode().splitlines())
        mlt = ET.fromstring(package.read("rough.mlt"))
    profile = mlt.find("profile")
    keys = ("width", "height", "frame_rate_num", "frame_rate_den")
    if [profile.get(k) for k in keys] != ["640", "360", "24", "1"]:
        raise ValueError("Wrong rough MLT profile")
    names = {c.get("id"): c.findtext("property[@name='resource']") for c in mlt.findall("chain")}
    entries = mlt.findall("playlist[@id='playlist0']/entry")
    for cut, row, entry in zip(cuts, rows, entries, strict=True):
        start, end, name, first = cut
        stop = first + end - start
        status = "missing" if name == "offset.mp4" else "matched"
        if ((names[entry.get("producer")], int(entry.get("in")), int(entry.get("out"))) != (name, first, stop - 1)
                or (row["media"], int(row["source_in"]), int(row["source_out"])) != (name, first, stop)
                or (row["status"], int(row["timeline_in"]), int(row["timeline_out"])) != (status, start, end)):
            raise ValueError(f"Wrong rough project link at {start}")


def check_rough(output, assets, plan):
    # Both visits to mesa.mp4 must fall back to the portrait timeline clock.
    cuts = [(c["start"], c["end"], "offset.mp4", c["start"]) if c["source"] == "mesa.mp4" else
            (c["start"], c["end"], c["source"], c["sourceStart"]) for c in plan["cuts"]]
    check_project(output, cuts)
    movie = output / "rough.mp4"
    long_edit.verify(movie, 240, (640, 360))
    pictures = {}
    for name in {c[2] for c in cuts}:
        portrait = name == "offset.mp4"
        with av.open((output if portrait else assets) / name) as src:
            pictures[name] = [f.reformat(width=202 if portrait else 640, height=360).to_ndarray()[:360]
                              for f in src.decode(video=0)]
    with av.open(movie) as media:
        frames = media.decode(video=0)
        for start, end, name, first in cuts:
            source = pictures[name]
            for i in range(start, end):
                y = next(frames).to_ndarray()[:360].astype(np.int16)
                if name == "offset.mp4":
                    # Allow a few pixels of ringing at each edge of the 202.5 px insert.
                    if max(np.abs(side - 16).mean() for side in (y[:, :215], y[:, -215:])) > 1:
                        raise ValueError(f"Missing black bars at {i}")
                    y = y[:, 219:421]
                target = first + i - start
                error = np.abs(y - source[target]).mean()
                if error > 8:
                    raise ValueError(f"Wrong picture at frame {i}, luma MAE {error:.2f}")
                for j in (target - 1, target + 1):
                    if 0 <= j < len(source) and np.abs(y - source[j]).mean() <= error:
                        raise ValueError(f"Frame {i} closer to {name} frame {j} than {target}")
    print("Verified rough MLT, CSV and 240 MP4 frames including 90 centered portrait frames.")


def main():
    assets = ROOT / "demo"
    plan = json.loads((assets / "manifest.json").read_text(encoding="utf-8"))
    positions = [7, 193, 377, 252, 115]
    count = plan["cuts"][-1]["end"]
    plan.update(sourceDir="demo", frames=count,
                profiles={"offset": {"reference": "offset.mp4", "xByCut": positions}})
    with TemporaryDirectory() as temp:
        output = Path(temp)
        sequence = render(assets, plan["cuts"], positions, width=202, height=360)
        long_edit.encode(output / "offset.mp4", sequence, (180, 320, 24), count)
        write_json(output / "manifest.json", plan)
        subprocess.run(["node", "scripts/measure_portrait.mjs", str(output)], cwd=ROOT, check=True, timeout=120)
        report = json.loads((output / "portrait.json").read_text(encoding="utf-8"))
        if (report["frames"]["correct"] != count or report["shots"]["exact"] != len(positions)
                or report["crop"]["maxAbsDx"] > 2):
            raise SystemExit("Landscape recovery changed on the five-shot road trip")
        subprocess.run(["node", "scripts/verify_rough_road.mjs", str(output)], cwd=ROOT, check=True, timeout=120)
        check_rough(output, assets, plan)


if __name__ == "__main__":
    main()
