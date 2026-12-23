"""Check the demo's restored.mlt after zero, one or two V1 splits in Shotcut.

Inspect timeline references only. The original MLT omits the sample rate,
so audio_hz is null unless the editor has written that metadata.
"""
import argparse
import json
from pathlib import Path
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
PLAN = json.loads((ROOT / "demo/manifest.json").read_text("utf-8"))
CUTS, FPS = PLAN["cuts"], PLAN["fps"]
COUNT = CUTS[-1]["end"]


def require(condition, message):
    if not condition:
        raise ValueError(message)


def frame(value):
    if ":" not in value:
        return int(value)
    # Shotcut rounds to milliseconds. Convert each endpoint independently.
    hours, minutes, seconds = value.replace(",", ".").split(":")
    return round((int(hours) * 3600 + int(minutes) * 60 + float(seconds)) * FPS)


def properties(node):
    return {p.attrib["name"]: p.text or "" for p in node.findall("property")}


def check(root, splits):
    profile = root.find("profile")
    require(profile is not None, "Missing project profile")
    size = [int(profile.attrib[k]) for k in ("width", "height")]
    denominator = int(profile.attrib["frame_rate_den"])
    require(size == [640, 360] and denominator > 0 and
            int(profile.attrib["frame_rate_num"]) == FPS * denominator,
            "Expected 640x360 at 24 fps")

    nodes = {n.get("id"): n for n in root if "id" in n.attrib}
    tractor, = root.findall("tractor")
    require(frame(tractor.get("in", "0")) == 0 and
            frame(tractor.get("out", str(COUNT - 1))) == COUNT - 1,
            "Unexpected timeline range")
    tracks = {}
    # Follow active tracks only. The project bin also lists all the media.
    for index, track in enumerate(tractor.findall("track")):
        playlist = nodes[track.attrib["producer"]]
        require(playlist.tag == "playlist" and playlist.find("blank") is None,
                "Expected a playlist without gaps")
        props = properties(playlist)
        entries = playlist.findall("entry")
        video = props.get("shotcut:video") == "1"
        audio = props.get("shotcut:audio") == "1"
        if not video and not audio:
            entry, = entries
            background = properties(nodes[entry.attrib["producer"]])
            require(index == 0 and background.get("mlt_service") in ("color", "colour") and
                    background.get("resource") in ("black", "0", "#000000", "#ff000000"),
                    "Unexpected extra track")
            continue
        name = "V1" if video else "A1"
        require(video != audio and name not in tracks and props.get("shotcut:name", name) == name,
                f"Unexpected track flags or name for {name}")
        hide = track.get("hide", "")
        require(hide in (("", "audio") if video else ("video",)), f"Unexpected {name} hide={hide}")
        tracks[name] = entries

    def clip(entry):
        node = nodes[entry.attrib["producer"]]
        props = properties(node)
        require(node.tag in ("chain", "producer") and
                props["mlt_service"] in ("avformat", "avformat-novalidate"),
                "Expected a media clip")
        source = props["resource"].replace("\\", "/").split("/")[-1]
        start = frame(entry.get("in", "0"))
        stop = frame(entry.attrib["out"]) + 1  # MLT out is inclusive.
        require(0 <= start < stop <= COUNT, f"Invalid range on {source}")
        return source, start, stop, props

    require(len(tracks["V1"]) == len(CUTS) + splits, "Unexpected V1 entry count")
    expected = [(c["source"], c["sourceStart"] + i)
                for c in CUTS for i in range(c["end"] - c["start"])]
    actual, starts = [], []
    for entry in tracks["V1"]:
        source, start, stop, props = clip(entry)
        require(props.get("video_index", "0") == props.get("vstream", "0") == "0",
                f"Wrong video stream on {source}")
        starts.append(len(actual))
        actual.extend((source, i) for i in range(start, stop))
    require(len(actual) == COUNT, f"V1 has {len(actual)} frames")
    for i, (got, wanted) in enumerate(zip(actual, expected, strict=True)):
        require(got == wanted, f"V1 frame {i} expected {wanted}, got {got}")
    original = {c["start"] for c in CUTS}
    extra = [i for i in starts if i not in original]
    require(len(extra) == splits, "An original cut is missing")
    for i, cut in zip(extra, (CUTS[0], CUTS[-1])):
        require(cut["start"] < i < cut["end"], f"Unexpected split at frame {i}")

    require(len(tracks["A1"]) == 1, "Expected one continuous A1 clip")
    source, start, stop, props = clip(tracks["A1"][0])
    require((source, start, stop) == ("proxy.mp4", 0, COUNT), "Wrong A1 source or range")
    require(props.get("astream", "0") == "0" and props.get("audio_index", "1") == "1",
            "Wrong A1 audio stream")
    rates = {int(v) for k, v in props.items() if k.endswith((".sample_rate", ".audio_frequency"))}
    require(not rates or rates == {48000}, f"Unexpected A1 sample rates {rates}")
    return dict(size=size, fps=FPS, video_entries=len(starts), video_frames=len(actual),
                split_frames=extra, audio_source=source, audio_frames=stop - start,
                audio_hz=next(iter(rates), None))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project", type=Path)
    parser.add_argument("--splits", type=int, choices=(0, 1, 2), default=0)
    args = parser.parse_args()
    try:
        print(json.dumps(check(ET.parse(args.project).getroot(), args.splits)))
    except (OSError, ET.ParseError, ValueError, KeyError, OverflowError) as exc:
        parser.exit(1, json.dumps({"error": str(exc)}) + "\n")
