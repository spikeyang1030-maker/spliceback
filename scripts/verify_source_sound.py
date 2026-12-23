"""Render locally generated recuts using only the three camera files."""
import argparse
from pathlib import Path
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET

import numpy as np

from verify_mix import CASES, PLAN, RATE, pictures, samples


def timeline(fps, slip):
    truth = []
    for cut in PLAN["cuts"]:
        start = cut["sourceStart"]
        stop = start + cut["end"] - cut["start"]
        if cut == PLAN["cuts"][-1]:
            if slip:
                start, stop = start - 1, stop - 1
            else:
                start -= round(2 * fps)
        truth.extend((cut["source"], i) for i in range(start, stop))
    return truth


def check_sound(output, sources, truth, fps):
    def boundary(i):
        return round(i * RATE / fps)

    # MLT may round samples separately at each edit at 30000/1001 fps.
    tolerance = 0 if RATE % fps == 0 else 3
    radius = tolerance + 1  # Search beyond the limit so excess lag fails explicitly.
    assert abs(output.shape[1] - boundary(len(truth))) <= tolerance, output.shape
    stats = []
    for i, (name, pos) in enumerate(truth):
        start = boundary(i)
        end = boundary(i + 1) if i + 1 < len(truth) else output.shape[1]
        offset = boundary(pos) - radius
        lags = []
        for label, original, rendered in zip("LR", sources[name], output):
            y = rendered[start:end]
            window = original[offset:offset + len(y) + 2 * radius]
            # Compare equal-length, normalized windows. Raw dot products favor
            # the louder side of a rising sound even when the samples align.
            offsets = np.lib.stride_tricks.sliding_window_view(window, len(y))
            norms = np.linalg.norm(offsets, axis=1) * np.linalg.norm(y)
            assert np.all(norms > 0), (label, i, "unexpected silence")
            peak = int(np.argmax(np.correlate(window, y) / norms))
            lags.append(radius - peak)
            x = window[peak:peak + len(y)]
            gain = np.sqrt((y @ y) / (x @ x))
            corr = (x @ y) / np.sqrt((x @ x) * (y @ y)) if gain else 0
            # Seeking into AAC can change decoded noise slightly.
            assert corr > .97 and abs(gain - 1) < .02, (
                f"{label} frame {i} expected {name} frame {pos}, gain={gain}, correlation={corr}"
            )
            stats.append((abs(peak - radius), gain, corr))
        assert lags[0] == lags[1] and abs(lags[0]) <= tolerance, (i, name, pos, lags)
    lag, gain, corr = np.transpose(stats)
    print(f"  L/R: {output.shape[1]} samples, max lag {max(lag):.0f}, "
          f"RMS gain {min(gain):.5f}..{max(gain):.5f}, min correlation {min(corr):.6f}")


def check(base, fps, melt, *, editor=False):
    images = {name: pictures(base / name, fps) for name in PLAN["sources"]}
    audio = {name: samples(base / name, 2) for name in PLAN["sources"]}
    keys = [(name, i) for name, rows in images.items() for i in range(len(rows))]
    vectors = np.concatenate(list(images.values()))
    with tempfile.TemporaryDirectory() as folder:
        work = Path(folder)
        for name in PLAN["sources"]:
            shutil.copyfile(base / name, work / name)
        projects = ["recut", "slip-source"] if fps == 24 and not editor else ["recut"]
        for project in projects:
            truth = timeline(fps, project == "slip-source")
            path = base / (project + ".mlt")
            # verify_shotcut.sh checks the two editor splits separately.
            resources = {Path(p.text).name for p in ET.parse(path).findall(".//property[@name='resource']")}
            assert resources - {"black", "0", "#000000", "#ff000000"} == set(PLAN["sources"]), resources
            shutil.copyfile(path, work / path.name)
            render = project + ".mkv"
            subprocess.run([
                melt, "-silent", path.name, "-consumer", "avformat:" + render,
                "vcodec=ffv1", "pix_fmt=yuv420p", "acodec=pcm_f32le", f"ar={RATE}", "channels=2",
                "real_time=-1", "threads=2",
            ], cwd=work, check=True, timeout=90)
            output = pictures(work / render, fps)
            assert len(output) == len(truth), (len(output), len(truth))
            for i, (row, target) in enumerate(zip(output, truth)):
                errors = ((vectors - row) ** 2).mean(axis=1)
                first, second = np.argsort(errors)[:2]
                assert errors[first] < errors[second] and keys[first] == target, (i, keys[first], target)
            print(f"{base.name}/{project}: {len(output)} V1 frames verified at {fps} fps.")
            check_sound(samples(work / render, 2), audio, truth, fps)


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run without -O to enable verification.")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["check", "editor"])
    parser.add_argument("directory", type=Path)
    parser.add_argument("--melt", default="melt")
    args = parser.parse_args()
    binary = shutil.which(args.melt)
    if not binary:
        raise SystemExit("Set the path to melt with --melt.")
    melt = str(Path(binary).resolve())
    if args.action == "editor":
        check(args.directory, CASES[0][1], melt, editor=True)
    else:
        for name, fps, _ in CASES:
            check(args.directory / name, fps, melt)
