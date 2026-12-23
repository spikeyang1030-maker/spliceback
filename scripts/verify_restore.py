"""Extract three pairs of unedited frames from a local test render and its proxy."""

from fractions import Fraction
import json
from pathlib import Path
import sys
import xml.etree.ElementTree as ET

import av
import numpy as np

from verify_size import detail_error

ROOT = Path(__file__).resolve().parents[1]
INPUT = ROOT / ".cache/long-field"
OUTPUT = Path(sys.argv[1]) if len(sys.argv) > 1 else INPUT / "stills"
SHOTS = [
    ("skyline", 138, "Shanghai at night", "上海夜景", "Tomtoom03",
     "Timelapse_de_nuit_de_la_vue_du_quartier_de_Lujiazui.webm"),
    ("forest", 231, "Pileated woodpecker", "北美黑啄木鸟", "E1754", "Pileated_Woodpecker.webm"),
    ("geese", 32, "Canada goose family", "加拿大雁一家", "Packer1028", "Canada_goose_family.webm"),
]
PROXY = "edit-01-proxy.mp4"
SIZE = (1280, 720)


def verify_project(cuts):
    tree = ET.parse(INPUT / "recovered.mlt")
    profile = tree.find("profile")
    assert (int(profile.get("width")), int(profile.get("height"))) == SIZE
    media = {chain.get("id"): chain.findtext("property[@name='resource']")
             for chain in tree.findall("chain")}
    entries = tree.findall("playlist[@id='playlist0']/entry")
    for entry, cut in zip(entries, cuts, strict=True):
        assert media[entry.get("producer")] == cut["source"]
        assert int(entry.get("in")) == cut["sourceStart"]
        assert int(entry.get("out")) + 1 - int(entry.get("in")) == cut["end"] - cut["start"]


def extract(name, positions, size, count):
    selected = {}
    with av.open(str(INPUT / name)) as clip:
        assert clip.streams.video[0].average_rate == 24
        frames = 0
        for n, frame in enumerate(clip.decode(video=0)):
            assert (frame.width, frame.height) == size and not frame.is_corrupt
            assert abs(frame.pts * frame.time_base - Fraction(n, 24)) <= Fraction(1, 1000)
            if n in positions:
                selected[n] = frame
            frames += 1
        assert frames == count
    assert len(selected) == len(positions)
    return selected


def y_plane(frame):
    return frame.reformat(*SIZE, format="yuv420p").to_ndarray()[:SIZE[1]]


def main():
    if not __debug__:
        raise SystemExit("Run without -O to enable verification.")
    plan = json.loads((INPUT / "manifest.json").read_text(encoding="utf-8"))
    results = json.loads((INPUT / "results.json").read_text(encoding="utf-8"))
    assert plan["seed"] == results["seed"] == 432079
    expected = plan["edits"]["edit-01"]["cuts"]
    actual = next(row["actual"] for row in results["records"] if row["profile"] == "proxy")
    verify_project(actual)
    positions = {shot[1] for shot in SHOTS}
    finished = extract(PROXY, positions, (640, 360), 4320)
    output = extract("recovered.mkv", positions, SIZE, 4320)
    metadata = []
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for name, t, en, zh, creator, commons in SHOTS:
        source = name + ".mp4"
        truth = next(c for c in expected if c["start"] <= t < c["end"])
        cut = next(c for c in actual if c["start"] <= t < c["end"])
        assert cut["status"] == "matched" and cut["source"] == truth["source"] == source
        pos = truth["sourceStart"] + t - truth["start"]
        assert pos == cut["sourceStart"] + t - cut["start"]
        # The source is a control only. The two PNGs come directly from decoded videos.
        original = extract(source, {pos}, SIZE, plan["sourceFrames"][source])[pos]
        rendered = y_plane(output[t])
        error = detail_error(rendered, y_plane(original))
        control = detail_error(rendered, y_plane(finished[t]))
        assert error < control / 2, (source, error, control)
        print(f"Frame {t} / {source} frame {pos}: gradient MSE {error:.3f}, proxy {control:.3f}")
        finished[t].to_image().save(OUTPUT / f"{name}-proxy.png")
        output[t].to_image().save(OUTPUT / f"{name}-render.png")
        metadata.append(dict(id=name, en=en, zh=zh, creator=creator,
                             page="https://commons.wikimedia.org/wiki/File:" + commons,
                             referenceFrame=t, sourceFrame=pos))
    script = "const shots = " + json.dumps(metadata, indent=2, ensure_ascii=False) + ";\n"
    (OUTPUT / "frames.js").write_text(script, encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
