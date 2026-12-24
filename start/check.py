# SPDX-License-Identifier: MIT
"""Run from the SpliceBack v0.7.0 source tree, with the site files beside this script."""
from pathlib import Path
from fractions import Fraction
import csv
import io
import sys
import zipfile
from xml.etree import ElementTree as ET

import av
import numpy as np

sys.path.insert(0, str(Path("scripts").resolve()))
from verify_split_export import blocks, nearest, pictures


def check_project(path, original, ranges):
    with zipfile.ZipFile(path) as archive:
        assert set(archive.namelist()) == {"MOV_0820.mp4", "shots.mlt", "shots.csv", "LICENSE.txt"}
        assert archive.read("MOV_0820.mp4") == original
        assert archive.read("LICENSE.txt")
        root = ET.fromstring(archive.read("shots.mlt"))
        resources = {chain.get("id"): chain.findtext("property[@name='resource']")
                     for chain in root.findall("./chain")}
        entries = root.findall("./playlist[@id='playlist0']/entry")
        assert all(resources[entry.get("producer")] == "MOV_0820.mp4" for entry in entries)
        # Shotcut's last frame is inclusive. The CSV instead ends just after the shot.
        assert ranges == [(int(e.get("in")), int(e.get("out")) + 1) for e in entries]
        rows = csv.DictReader(io.StringIO(archive.read("shots.csv").decode()))
        fields = ("timeline_in", "timeline_out", "source_in", "source_out")
        cursor = 0
        for (start, end), row in zip(ranges, rows, strict=True):
            assert row["media"] == "MOV_0820.mp4"
            stop = cursor + end - start
            assert tuple(int(row[c]) for c in fields) == (cursor, stop, start, end)
            cursor = stop


def verify(folder):
    original = folder / "cut-1.mp4"
    frames = list(pictures(original, Fraction(24)))
    assert len(frames) == 240
    sums = np.stack([blocks(frame) for frame in frames])
    cuts = [0, 55, 118, 185, 240]
    for first in range(4):
        order = [first] + [i for i in range(4) if i != first]
        ranges = [(cuts[i], cuts[i + 1]) for i in order]
        expected = [frame for a, b in ranges for frame in range(a, b)]
        check_project(folder / f"shots-{first+1}.zip", original.read_bytes(), ranges)
        path = folder / f"cut-{first+1}.mp4"
        with av.open(str(path)) as movie:
            assert not movie.streams.audio
        output = pictures(path, Fraction(24))
        for i, (frame, target) in enumerate(zip(output, expected, strict=True)):
            assert nearest(frames, sums, frame, target) == [target], (path.name, i, target)
        print(path.name, "240 unique matches, original, CSV and Shotcut ranges OK")


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run without -O so checks are active.")
    verify(Path(__file__).resolve().parent)
