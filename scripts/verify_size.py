"""Check original-size exports against full-resolution frames and an upscaled control.

Run make DIR, verify_size.mjs DIR, then check DIR [melt]. Only render local test projects.
"""
import argparse
from fractions import Fraction
from pathlib import Path
import shutil
import subprocess
import xml.etree.ElementTree as ET
from zipfile import ZipFile

import av
import numpy as np

from verify_mix import DEMO, PLAN, RATE, samples, verify_audio

PROXY = "proxy.mp4"
LOW, HIGH = (320, 180), (640, 360)
CUTS = PLAN["cuts"]
FPS, COUNT = PLAN["fps"], CUTS[-1]["end"]


def make(base):
    from imageio_ffmpeg import get_ffmpeg_exe

    base.mkdir(parents=True, exist_ok=True)
    with ZipFile(DEMO.parent / "dist/SpliceBack-example.zip") as archive:
        for name in PLAN["sources"]:
            (base / name).write_bytes(archive.read(name))
        subprocess.run([
            get_ffmpeg_exe(), "-loglevel", "error", "-y", "-i", "pipe:0",
            "-vf", "scale=320:180", "-c:v", "libx264", "-crf", "21", "-threads", "2",
            "-c:a", "copy", str(base / PROXY),
        ], input=archive.read(PLAN["reference"]), check=True, timeout=90)


def check_projects(base):
    for name, mlt_size, xml_size in [("default", LOW, LOW), ("original", HIGH, HIGH), ("kept", HIGH, LOW)]:
        project = ET.parse(base / (name + ".mlt"))
        profile = project.find("profile")
        assert (int(profile.get("width")), int(profile.get("height"))) == mlt_size
        media = {chain.get("id"): chain.findtext("property[@name='resource']")
                 for chain in project.findall("chain")}
        entries = project.findall("playlist[@id='playlist0']/entry")

        video = ET.parse(base / (name + ".xml")).find("sequence/media/video")
        fmt = video.find("format/samplecharacteristics")
        assert (int(fmt.findtext("width")), int(fmt.findtext("height"))) == xml_size
        paths = {f.get("id"): f.findtext("pathurl") for f in video.findall(".//file[pathurl]")}
        for cut, entry, item in zip(CUTS, entries, video.findall("track/clipitem"), strict=True):
            kept = name == "kept" and cut == CUTS[-1]
            source = PROXY if kept else cut["source"]
            start = cut["start"] if kept else cut["sourceStart"]
            end = start + cut["end"] - cut["start"]
            assert media[entry.get("producer")] == paths[item.find("file").get("id")] == source
            assert (int(entry.get("in")), int(entry.get("out"))) == (start, end - 1)
            assert [int(item.findtext(k)) for k in ("start", "end", "in", "out")] == [
                cut["start"], cut["end"], start, end]


def pictures(path, size=HIGH):
    with av.open(str(path)) as media:
        assert media.streams.video[0].average_rate == FPS
        for i, frame in enumerate(media.decode(video=0)):
            assert (frame.width, frame.height) == size
            assert abs(frame.pts * frame.time_base - Fraction(i, FPS)) <= Fraction(1, 1000)
            # Compare the Y plane at project size, including the upscaled negative control.
            yield frame.reformat(*HIGH, format="yuv420p").to_ndarray()[:HIGH[1]]


def detail_error(output, expected):
    # Compare adjacent pixels to avoid penalizing a 601/709 brightness shift.
    return np.mean(np.diff(output.astype(np.float32) - expected, axis=1) ** 2)


def check(base, melt, *, editor=False):
    if not editor:
        check_projects(base)
    binary = shutil.which(melt)
    if not binary:
        raise SystemExit("Pass the path to an installed melt executable.")
    sources = {name: list(pictures(base / name)) for name in PLAN["sources"]}
    truth = [sources[cut["source"]][cut["sourceStart"] + i]
             for cut in CUTS for i in range(cut["end"] - cut["start"])]
    proxy = list(pictures(base / PROXY, LOW))
    audio = samples(base / PROXY, 2)[:, :COUNT * RATE // FPS]
    cases = ([("saved-1", COUNT), ("saved-2", COUNT)] if editor else
             [("original", COUNT), ("kept", CUTS[-1]["start"])])
    for name, linked in cases:
        render = name + ".mkv"
        subprocess.run([
            str(Path(binary).resolve()), "-silent", name + ".mlt", "-consumer", "avformat:" + render,
            "vcodec=ffv1", "pix_fmt=yuv420p", "acodec=pcm_f32le", f"ar={RATE}", "channels=2",
            "real_time=-1", "threads=2",
        ], cwd=base, check=True, timeout=90)
        output = pictures(base / render)
        for i, (frame, original, scaled) in enumerate(zip(output, truth, proxy, strict=True)):
            expected, other = (original, scaled) if i < linked else (scaled, original)
            error, control = detail_error(frame, expected), detail_error(frame, other)
            # Allow different MLT interpolation kernels on the upscaled shot.
            assert error < control / 2, (name, i, error, control)
        print(f"{name}: verified detail on {linked} original and {COUNT - linked} upscaled frames.")
        verify_audio(audio, samples(base / render, 2), COUNT)


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run without -O to enable verification.")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["make", "check", "editor"])
    parser.add_argument("directory", type=Path)
    parser.add_argument("melt", nargs="?", default="melt")
    args = parser.parse_args()
    if args.action == "make":
        make(args.directory)
    else:
        check(args.directory, args.melt, editor=args.action == "editor")
