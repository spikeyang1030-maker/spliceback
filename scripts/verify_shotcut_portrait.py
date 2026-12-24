"""Check the two moving shots from field/check_motion.py after Shotcut splits."""
import argparse
from pathlib import Path
import shutil
import subprocess
import xml.etree.ElementTree as ET

import av
import numpy as np

from check_shotcut import BLACK, frame, media_name, properties, require

# File, source in, initial crop left, pixels moved per frame. The two shots
# last 48 frames each. Keep this prediction independent of the exported XML.
SHOTS = (("mesa.mp4", 24, 342, 4), ("alpine.mp4", 82, 551, -4))
COUNT = 96
ORACLE = Path(__file__).resolve().parents[1] / ".cache/portrait-oracle.mp4"


def framing(chain, first, stop):
    # Shotcut can clone the chain and rebase the animation at a split. Evaluate
    # each rectangle in filter-local time, including keys outside the new cut.
    effect, = [f for f in chain.findall("filter") if properties(f).get("mlt_service") == "affine"]
    props = properties(effect)
    require(props.get("shotcut:filter") == "affineSizePosition" and props.get("disable", "0") == "0",
            "Missing active Size, Position & Rotate filter")
    start = frame(effect.get("in", "0"))
    end = frame(effect.get("out", chain.get("out", "143")))
    require(start <= first < stop <= end + 1, "Filter does not span the clip")

    times, left = [], []
    for key in props["transition.rect"].strip(";").split(";"):
        time, rect = key.split("=")
        pos = frame(time)
        # Negative MLT animation positions count backwards from the end.
        times.append(start + pos if pos >= 0 else end + 1 + pos)
        x, y, width, height, *opacity = map(float, rect.translate(str.maketrans("/:x", "   ")).split())
        require(abs(y) <= 1 and abs(height - 640) <= 1 and 1136 <= width <= 1142
                and opacity in ([], [1]), f"Unexpected portrait rectangle {rect}")
        left.append(-x * 1280 / width)
    require(len(times) >= 2 and all(a < b for a, b in zip(times, times[1:])),
            "Expected ordered position keyframes")
    return np.interp(np.arange(first, stop), times, left)


def check_project(path, splits):
    root = ET.parse(path).getroot()
    p = root.find("profile")
    require((p.get("width"), p.get("height")) == ("360", "640")
            and int(p.get("frame_rate_num")) == 24 * int(p.get("frame_rate_den"))
            and p.get("sample_aspect_num") == p.get("sample_aspect_den")
            and 16 * int(p.get("display_aspect_num")) == 9 * int(p.get("display_aspect_den")),
            "Expected square-pixel 360x640 at 24 fps")
    nodes = {n.get("id"): n for n in root if "id" in n.attrib}
    tractor, = root.findall("tractor")
    background, track = tractor.findall("track")
    bg, = nodes[background.get("producer")].findall("entry")
    require(properties(nodes[bg.get("producer")])["resource"] in BLACK, "Unexpected background")
    playlist = nodes[track.get("producer")]
    require(properties(playlist).get("shotcut:video") == "1" and playlist.find("blank") is None
            and track.get("hide", "") in ("", "audio"), "Expected a continuous visible V1")
    cuts = sorted([0, 48, COUNT] + [24, 72][:splits])
    worst = 0
    for entry, a, b in zip(playlist.findall("entry"), cuts[:-1], cuts[1:], strict=True):
        name, source_in, x, dx = SHOTS[a // 48]
        chain = nodes[entry.get("producer")]
        props = properties(chain)
        require(props.get("mlt_service") in ("avformat", "avformat-novalidate")
                and media_name(props["resource"]) == name, f"Expected {name} at frame {a}")
        first, stop = frame(entry.get("in", "0")), frame(entry.get("out")) + 1
        require(first == source_in + a % 48 and stop - first == b - a,
                f"Wrong {name} interval [{first}, {stop}) at frame {a}")
        expected = x + dx * (np.arange(a, b) % 48)
        error = np.abs(framing(chain, first, stop) - expected)
        # The tracker allows two source pixels, curve simplification one more.
        require(error.max() <= 3.1, f"Crop off by {error.max():.2f} px at frame {a + error.argmax()}")
        worst = max(worst, error.max())
    print(f"{path.name}: V1 cuts {cuts[1:-1]}, maximum crop error {worst:.2f} source pixels")


def pictures(path):
    with av.open(str(path)) as media:
        require(len(media.streams.video) == 1 and media.streams.video[0].average_rate == 24,
                f"Expected one 24 fps video in {path.name}")
        for i, f in enumerate(media.decode(video=0)):
            require((f.width, f.height) == (360, 640) and not f.is_corrupt
                    and abs(f.time - i / 24) <= .001, f"Invalid {path.name} frame {i}")
            yield f.to_ndarray(format="yuv420p")[:640].astype(np.int16)


def compare_sample(movie, reference):
    """Compare the separately distributed 240-frame sample after rendering."""
    truth = np.stack(list(pictures(reference)))
    require(len(truth) == 240, "Expected the ten-second tracking demo")
    grid = truth[:, 1::5, 1::5].copy()
    errors = []
    for i, (image, target) in enumerate(zip(pictures(movie), truth, strict=True)):
        errors.append(np.abs(image - target).mean())
        scores = np.abs(image[1::5, 1::5] - grid).mean(axis=(1, 2))
        require(errors[-1] < 6 and scores[i] < np.delete(scores, i).min(),
                f"Sample frame {i}: luma MAE {errors[-1]:.3f}, nearest frame {scores.argmin()}")
    print(f"{len(errors)} sample frames matched, mean luma MAE {np.mean(errors):.4f}, "
          f"worst {max(errors):.4f}")


def render(base, melt, oracle, editor):
    binary = shutil.which(melt)
    if not binary:
        raise SystemExit("Set the path to melt with --melt.")
    truth = np.stack(list(pictures(oracle)))
    require(len(truth) == COUNT, "Expected a 96-frame portrait reference")
    baseline = []
    projects = ["before-1", "saved-1", "saved-2"] if editor else ["portrait"]
    for splits, name in enumerate(projects):
        check_project(base / (name + ".mlt"), splits)
        movie = name + ".mkv"
        subprocess.run([str(Path(binary).resolve()), "-silent", name + ".mlt",
                        "-consumer", "avformat:" + movie, "vcodec=ffv1", "pix_fmt=yuv420p",
                        "an=1", "real_time=-1", "threads=2"], cwd=base, check=True, timeout=90)
        worst, change = 0, 0
        for i, (image, target) in enumerate(zip(pictures(base / movie), truth, strict=True)):
            # Check the entire Y plane and find the nearest reference time on a grid.
            error = np.abs(image - target).mean()
            scores = np.abs(image[::5, ::5] - truth[:, ::5, ::5]).mean(axis=(1, 2))
            require(error <= 6 and scores[i] < np.delete(scores, i).min(),
                    f"{name} frame {i}: luma MAE {error:.3f}, nearest frame {scores.argmin()}")
            worst = max(worst, error)
            if not splits:
                baseline.append(image)
            else:
                drift = np.abs(image - baseline[i]).mean()
                require(drift <= 1, f"{name} frame {i} changed after split: luma MAE {drift:.3f}")
                change = max(change, drift)
        print(f"{name}: {COUNT} frames matched, worst luma MAE {worst:.3f} vs reference, "
              f"{change:.3f} vs initial render")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["project", "check", "editor", "sample"])
    parser.add_argument("path", type=Path, help="MLT for project, rendered movie for sample, directory otherwise")
    parser.add_argument("--splits", type=int, choices=(0, 1, 2), default=0)
    parser.add_argument("--melt", default="melt")
    parser.add_argument("--oracle", type=Path)
    args = parser.parse_args()
    if args.action == "project":
        check_project(args.path, args.splits)
    elif args.action == "sample":
        compare_sample(args.path, args.oracle or Path(".cache/wide-demo/moving/tracking.mp4"))
    else:
        render(args.path, args.melt, args.oracle or ORACLE, args.action == "editor")
