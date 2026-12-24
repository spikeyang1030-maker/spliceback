"""Check browser MP4s and render the browser's one-file Shotcut projects in both orders."""
import argparse
from fractions import Fraction
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
import xml.etree.ElementTree as ET

import av
import numpy as np

from verify_mix import MIX, RATE, CASES, samples, verify_audio


OUTPUT = Path(".cache/split-output")


def pictures(path, rate):
    with av.open(str(path)) as media:
        stream, = media.streams.video
        assert (stream.average_rate, stream.cctx.width, stream.cctx.height) == (rate, 640, 360)
        for i, frame in enumerate(media.decode(video=0)):
            assert abs(frame.pts * frame.time_base - i / rate) <= Fraction(1, 1000)
            yield frame.to_ndarray(format="gray")


def blocks(image):
    return image.reshape(45, 8, 80, 8).sum(axis=(1, 3), dtype=np.int16).reshape(-1)


def nearest(original, sums, actual, expected):
    # The absolute difference of two 8x8 sums bounds the pixel L1 distance
    # from below. Inspect every frame that could tie or beat the expected one.
    lower = np.abs(sums - blocks(actual)).sum(axis=1, dtype=np.int32)
    target = actual.astype(np.int16)
    score = np.abs(target - original[expected]).sum()
    return [int(i) for i in np.flatnonzero(lower <= score) if np.abs(target - original[i]).sum() <= score]


def check(melt, name, movie, cuts, fps, channels):
    with TemporaryDirectory(dir=OUTPUT) as folder:
        work = Path(folder)
        shutil.copyfile(movie, work / movie.name)
        shutil.copyfile(OUTPUT / f"{name}.mlt", work / "split.mlt")
        project = ET.parse(work / "split.mlt")
        assert {p.text for p in project.findall("./chain/property[@name='resource']")} == {movie.name}
        playlist = project.find("./playlist[@id='playlist0']")
        entries = playlist.findall("./entry")
        assert [(int(e.get("in")), int(e.get("out"))+1) for e in entries] == list(zip(cuts, cuts[1:]))
        # Move the last shot to the beginning without changing A1. The expected
        # picture order comes from the known fixtures, never the exported XML.
        playlist.remove(entries[-1])
        playlist.insert(list(playlist).index(entries[0]), entries[-1])
        project.write(work / "moved.mlt", encoding="utf-8", xml_declaration=True)
        # Also render the browser's own reorder. It moves the second shot
        # to the front. Its A1, when present, must still be continuous.
        shutil.copyfile(OUTPUT / f"{name}-reordered.mlt", work / "second.mlt")
        original = list(pictures(movie, fps))
        sums = np.stack([blocks(image) for image in original])
        assert len(original) == cuts[-1]
        frames = list(range(len(original)))
        second = frames[cuts[1]:cuts[2]] + frames[:cuts[1]] + frames[cuts[2]:]
        silent = OUTPUT / f"{name}-silent.mp4"
        with av.open(str(silent)) as media:
            assert len(media.streams.audio) == 0
        for i, (picture, expected) in enumerate(zip(pictures(silent, fps), second, strict=True)):
            winner = nearest(original, sums, picture, expected)
            assert winner == [expected], (name, "silent", i, winner, expected)
        print(f"{name}/browser verified {len(second)} silent frames at {fps} fps")
        orders = {"split": frames, "moved": frames[cuts[-2]:] + frames[:cuts[-2]], "second": second}
        for project_name, order in orders.items():
            render = project_name + ".mkv"
            audio = ["acodec=pcm_f32le", f"ar={RATE}", "channels=2"] if channels else ["an=1"]
            subprocess.run([melt, "-silent", project_name + ".mlt", "-consumer", "avformat:" + render,
                            "vcodec=ffv1", "pix_fmt=yuv420p", *audio, "real_time=-1", "threads=2"],
                           cwd=work, check=True, timeout=90)
            output = pictures(work / render, fps)
            for i, (picture, expected) in enumerate(zip(output, order, strict=True)):
                winner = nearest(original, sums, picture, expected)
                assert winner == [expected], (name, project_name, i, winner, expected)
            print(f"{name}/{project_name} verified {len(order)} frames at {fps} fps")
            if channels:
                count = int(len(order)*RATE/fps)
                verify_audio(samples(movie, channels)[:, :count], samples(work / render, 2), len(order))


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run without -O to enable verification.")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--melt", default="melt")
    binary = Path(shutil.which(parser.parse_args().melt) or "").resolve()
    if not binary.is_file():
        raise SystemExit("Pass --melt with a path to the MLT renderer.")
    check(binary, "shots", OUTPUT / "MOV_0820.mp4", [0, 55, 118, 185, 240], Fraction(24), 0)
    for case, rate, n in CASES:
        check(binary, case, Path(".cache/mix") / case / MIX, [0, 42, 94, 142, 184, 240], rate, n)
