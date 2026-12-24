"""Rebuild the side-by-side Shotcut example from the published project.

Use Python 3.12+, PyAV 19.1.0, NumPy, and MLT melt with the affine and
avformat modules. Get the unmodified 6.1 MiB archive from
https://spikeyang1030-maker.github.io/spliceback/wide/SpliceBack-portrait.zip
and run in a directory where a new keyframe-render folder can be created:

    python reproduce.py SpliceBack-portrait.zip --melt melt

This script renders both versions at full resolution with FFV1. It compares
all decoded Y, U and V samples before encoding the 63-frame preview.
The offset is in output pixels. Frame numbers start at zero.
"""
import argparse
from fractions import Fraction
from hashlib import sha256
from pathlib import Path
import shutil
import subprocess
from xml.etree.ElementTree import parse
from zipfile import ZipFile

import av
import numpy as np

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("sample", type=Path)
parser.add_argument("--melt", default="melt")
args = parser.parse_args()
melt = shutil.which(args.melt)
if not melt:
    parser.error("Specify the path to the MLT melt executable using --melt.")
expected = "620b9ee12d929966a5117df3dadfbcfe374554251e2d3cb2a71a8e64fb3cb109"
if sha256(args.sample.read_bytes()).hexdigest() != expected:
    parser.error("Use the original SpliceBack-portrait.zip from this demonstration.")

home = Path("keyframe-render").resolve()
home.mkdir()
with ZipFile(args.sample) as archive:
    for name in ["portrait.mlt", "geese.mp4", "station.mp4", "skyline.mp4", "LICENSE.txt"]:
        (home / name).write_bytes(archive.read(name))

project = parse(home / "portrait.mlt")
rect = project.find('./playlist[@id="playlist0"]/filter/property[@name="transition.rect"]')
keys = rect.text.split(";")
index = next(i for i, key in enumerate(keys) if key.startswith("77="))
fields = keys[index].split("=")[1].split()
fields[0] = str(round(float(fields[0]) - 60, 6))
keys[index] = "77=" + " ".join(fields)
rect.text = ";".join(keys)
project.write(home / "edited.mlt", encoding="utf-8", xml_declaration=True)
for name in ["portrait", "edited"]:
    subprocess.run([str(Path(melt).resolve()), "-silent", name + ".mlt",
                    "-consumer", "avformat:" + name + ".mkv", "vcodec=ffv1",
                    "pix_fmt=yuv420p", "an=1", "real_time=-1", "threads=2"],
                   cwd=home, check=True, timeout=120)


def decode(name):
    with av.open(str(home / f"{name}.mkv")) as src:
        for i, frame in enumerate(src.decode(video=0)):
            if (frame.width, frame.height) != (360, 640) or abs(frame.time - i / 24) > 0.001:
                raise ValueError(f"Bad frame {i} in {name}")
            yield frame.to_ndarray(format="yuv420p")


def side_by_side(left, right, time):
    # PyAV stacks the three planes of each frame into one array with
    # 360 columns. Join the corresponding planes before repacking them.
    planes = []
    for start, end, width in [(0, 640, 360), (640, 800, 180), (800, 960, 180)]:
        a, b = [image[start:end].reshape(-1, width) for image in (left, right)]
        planes.append(np.hstack([a, b]).reshape(-1, 720))
    pair = av.VideoFrame.from_ndarray(np.vstack(planes), format="yuv420p")
    pair.pts = time
    pair.time_base = Fraction(1, 24)
    return pair


dest = home / "comparison.mp4"
changed = []
count = 0
with av.open(str(dest), "w", options={"movflags": "+faststart"}) as dst:
    stream = dst.add_stream("libx264", rate=24)
    stream.cctx.width = 720
    stream.cctx.height = 640
    stream.cctx.pix_fmt = "yuv420p"
    stream.cctx.options = {"crf": "17", "preset": "medium", "g": "1", "bf": "0"}
    for i, (left, right) in enumerate(zip(decode("portrait"), decode("edited"), strict=True)):
        count += 1
        if not np.array_equal(left, right):
            changed.append(i)
        if i == 77 and not np.array_equal(left[:640, 60:], right[:640, :-60]):
            raise ValueError("Frame 77 does not show a 60-pixel left shift")
        if 55 <= i < 118:
            for packet in stream.encode(side_by_side(left, right, i - 55)):
                dst.mux(packet)
    for packet in stream.encode():
        dst.mux(packet)

if count != 240 or changed != list(range(71, 91)):
    raise ValueError(f"Decoded {count} frames. Unexpected changed frames {changed}")
with av.open(str(dest)) as preview:
    if len(preview.streams) != 1 or preview.streams.video[0].frames != 63:
        raise ValueError("Expected a silent 63-frame preview")
    for i, frame in enumerate(preview.decode(video=0)):
        if abs(frame.time - i / 24) >= 0.0001 or not frame.key_frame:
            raise ValueError(f"Unexpected preview timestamp or frame type at {i}")
print(f"Changed frames {changed[0]} to {changed[-1]} ({len(changed)} of 240). Preview: {dest}")
