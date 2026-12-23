"""Check restored.mlt, short.mlt or recut.mlt after zero, one or two V1 splits in Shotcut.

The source-sound recut also checks unused media for a leftover mix.
The original MLT omits the sample rate, so audio_hz is null unless
the editor has written that metadata.
"""
import argparse
import json
from pathlib import Path
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
PLAN = json.loads((ROOT / "demo/manifest.json").read_text("utf-8"))
CUTS, FPS = PLAN["cuts"], PLAN["fps"]
SOURCE_FRAMES = CUTS[-1]["end"]
BLACK = ("black", "0", "#000000", "#ff000000")
# Half-open source ranges in reference.mp4, shared with the render verifier.
SHORT_SPANS = ((0, 42), (56, 92), (112, 141), (184, 239))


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


def media_name(resource):
    return resource.replace("\\", "/").split("/")[-1]


def sample_rates(props):
    return {int(v) for k, v in props.items() if k.endswith((".sample_rate", ".audio_frequency"))}


def check(root, splits, *, short=False, recut=False):
    require(splits in (0, 1, 2), "Expected zero, one or two splits")
    require(not (short and recut), "Choose only one project type")
    if short:
        spans = [(PLAN["reference"], a, b) for a, b in SHORT_SPANS]
    else:
        spans = [(c["source"], c["sourceStart"], c["sourceStart"] + c["end"] - c["start"])
                 for c in CUTS]
        if recut:
            # Reveal two seconds of the final take before its original in point.
            source, start, stop = spans[-1]
            spans[-1] = (source, start - 2 * FPS, stop)
    expected, original = [], []
    for source, start, stop in spans:
        original.append(len(expected))
        expected.extend((source, i) for i in range(start, stop))
    count = len(expected)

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
            frame(tractor.get("out", str(count - 1))) == count - 1,
            "Unexpected timeline range")
    tracks = {}
    video_muted = False
    # Follow active tracks for timing. The bin also lists all the media.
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
                    background.get("resource") in BLACK,
                    "Unexpected extra track")
            continue
        name = "V1" if video else "A1"
        require(video != audio and name not in tracks and props.get("shotcut:name", name) == name,
                f"Unexpected track flags or name for {name}")
        hide = track.get("hide", "")
        require(hide in (("", "audio") if video else ("video",)), f"Unexpected {name} hide={hide}")
        tracks[name] = entries
        if video:
            video_muted = hide == "audio"

    if recut:
        require("A1" not in tracks, "Unexpected A1 in source-sound recut")
        require(not video_muted, "V1 audio is muted")
        require(properties(tractor).get("shotcut:projectAudioChannels", "2") == "2",
                "Expected stereo project audio")
        # Also reject references to the old movie in the bin or unused producers.
        for node in root.findall(".//property[@name='resource']"):
            resource = node.text or ""
            require(resource in BLACK or media_name(resource) in PLAN["sources"],
                    f"Unexpected resource {resource}")

    def clip(entry):
        node = nodes[entry.attrib["producer"]]
        props = properties(node)
        require(node.tag in ("chain", "producer") and
                props["mlt_service"] in ("avformat", "avformat-novalidate"),
                "Expected a media clip")
        source = media_name(props["resource"])
        start = frame(entry.get("in", "0"))
        stop = frame(entry.attrib["out"]) + 1  # MLT out is inclusive.
        require(0 <= start < stop <= SOURCE_FRAMES, f"Invalid range on {source}")
        return source, start, stop, props

    require(len(tracks.get("V1", [])) == len(spans) + splits, "Unexpected V1 entry count")
    actual, starts = [], []
    rates = set()
    for entry in tracks["V1"]:
        source, start, stop, props = clip(entry)
        require(props.get("video_index", "0") == props.get("vstream", "0") == "0",
                f"Wrong video stream on {source}")
        if short and not video_muted:
            # reference.mp4 has camera audio. Check every chain, including split copies.
            selectors = {props[k] for k in ("audio_index", "astream") if k in props}
            require(selectors == {"-1"}, "V1 audio is not muted")
        if recut:
            # Each fixture has video stream 0 followed by a single AAC stream.
            require(props.get("astream", "0") == "0" and props.get("audio_index", "1") == "1",
                    f"Wrong V1 audio stream on {source}")
            rates.update(sample_rates(props))
            require(not rates or rates == {48000}, f"Unexpected V1 sample rates {rates}")
        starts.append(len(actual))
        actual.extend((source, i) for i in range(start, stop))
    require(len(actual) == count, f"V1 has {len(actual)} frames")
    for i, (got, wanted) in enumerate(zip(actual, expected, strict=True)):
        require(got == wanted, f"V1 frame {i} expected {wanted}, got {got}")
    extra = [i for i in starts if i not in original]
    require(len(extra) == splits, "An original cut is missing")
    for i, (a, b) in zip(extra, ((0, original[1]), (original[-1], count))):
        require(a < i < b, f"Unexpected split at frame {i}")

    if recut:
        audio_source = "V1"
    else:
        audio_source, audio_index = ("last-light.mp3", "0") if short else ("proxy.mp4", "1")
        require(len(tracks.get("A1", [])) == 1, "Expected one continuous A1 clip")
        source, start, stop, props = clip(tracks["A1"][0])
        require((source, start, stop) == (audio_source, 0, count), "Wrong A1 source or range")
        require(props.get("astream", "0") == "0" and props.get("audio_index", audio_index) == audio_index,
                "Wrong A1 audio stream")
        rates = sample_rates(props)
        require(not rates or rates == {48000}, f"Unexpected A1 sample rates {rates}")
    return dict(size=size, fps=FPS, video_entries=len(starts), video_frames=len(actual),
                split_frames=extra, audio_source=audio_source, audio_frames=count,
                audio_hz=next(iter(rates), None))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project", type=Path)
    kind = parser.add_mutually_exclusive_group()
    kind.add_argument("--short", action="store_true", help="Check the 162-frame MP3 recut")
    kind.add_argument("--recut", action="store_true", help="Check the 288-frame source-sound recut")
    parser.add_argument("--splits", type=int, choices=(0, 1, 2), default=0)
    args = parser.parse_args()
    try:
        print(json.dumps(check(ET.parse(args.project).getroot(), args.splits,
                               short=args.short, recut=args.recut)))
    except (OSError, ET.ParseError, ValueError, KeyError, OverflowError) as exc:
        parser.exit(1, json.dumps({"error": str(exc)}) + "\n")
