"""Optional integration check. See docs/export.md for the reader versions."""

import json
import math
from pathlib import Path
import subprocess
import sys
from urllib.parse import quote

import opentimelineio as otio


# Exercise the browser serializers themselves. Use UTF-8 pipes to keep this
# independent of the terminal's encoding on Windows.
GENERATE = r"""
import { toOtio, toXmeml } from "./src/core/export.ts";
for (const fps of [24, 30000 / 1001]) {
  const reference = {
    id: "r", name: "成片 #1 & 2%.mp4", width: 1920, height: 1080, fps, frameCount: 60,
  };
  const sources = [{...reference, id: "a", name: "镜头 #1 & 2%.mov", frameCount: 300}];
  const match = {sourceId: "a", sourceStart: 275, score: 0.97};
  const segments = [
    {start: 0, end: 25, status: "matched", match, alternatives: []},
    {start: 25, end: 26, status: "ambiguous", match: null, alternatives: [match]},
    {start: 26, end: 30, status: "missing", match: null, alternatives: []},
    {start: 30, end: 35, status: "kept", match: null, alternatives: []},
    {start: 35, end: 60, status: "matched", match: {...match, sourceStart: 3, manual: true}, alternatives: []},
  ];
  for (const root of ["", "C:\\素材 A", "/Volumes/素材 #1%"]) {
    const edit = {reference, sources, segments};
    console.log(JSON.stringify([fps, root, toOtio(edit, root), toXmeml(edit, root), toOtio(edit, root, true)]));
  }
}
"""


def check(timeline, fps, root, mix=False):
    def expect(time, frame):
        assert math.isclose(time.rate, fps) and time.value == frame, (time, fps, frame)

    expect(timeline.global_start_time, 0)
    expect(timeline.duration(), 60)
    assert len(timeline.tracks) == (2 if mix else 1)
    track = timeline.tracks[0]
    assert track.kind == otio.schema.TrackKind.Video
    camera = "镜头 #1 & 2%.mov"
    finished = "成片 #1 & 2%.mp4"
    prefix = {"": "", "C:\\素材 A": "file:///C:/素材 A/", "/Volumes/素材 #1%": "file:///Volumes/素材 #1%/"}[root]
    expected = [
        (0, 25, 275, 300, camera, ""),
        (25, 1, 25, 60, finished, "[AMBIGUOUS] "),
        (26, 4, 26, 60, finished, "[MISSING] "),
        (30, 5, 30, 60, finished, "[KEPT] "),
        (35, 25, 3, 300, camera, ""),
    ]
    for clip, row in zip(track, expected, strict=True):
        start, length, source, available, filename, label = row
        assert isinstance(clip, otio.schema.Clip)
        assert clip.name == label + filename
        expect(clip.range_in_parent().start_time, start)
        expect(clip.source_range.start_time, source)
        expect(clip.duration(), length)
        media = clip.media_reference
        expect(media.available_range.start_time, 0)
        expect(media.available_range.duration, available)
        assert media.target_url == quote(prefix + filename, safe="/:")
    if mix:
        audio = timeline.tracks[1]
        assert audio.kind == otio.schema.TrackKind.Audio and audio.name == "A1"
        assert audio.enabled and len(audio) == 1
        clip = audio[0]
        assert isinstance(clip, otio.schema.Clip) and clip.enabled
        assert clip.name == finished
        expect(clip.range_in_parent().start_time, 0)
        expect(clip.source_range.start_time, 0)
        expect(clip.duration(), 60)
        assert clip.media_reference.available_range == clip.source_range
        assert clip.media_reference.target_url == quote(prefix + finished, safe="/:")


def check_downloads(folder):
    for case, rate in [("stereo24", 24), ("mono2997", 30000/1001)]:
        data = (folder / case / "audio.otio").read_text("utf-8")
        without = json.loads(data)
        without["tracks"]["children"].pop()
        assert without == json.loads((folder / case / "video.otio").read_text("utf-8"))
        timeline = otio.adapters.read_from_string(data, adapter_name="otio_json")
        video, audio = timeline.tracks
        assert video.kind == otio.schema.TrackKind.Video and len(video) == 5
        assert audio.kind == otio.schema.TrackKind.Audio and audio.enabled
        mix, = audio
        assert isinstance(mix, otio.schema.Clip) and mix.enabled
        expected = otio.opentime.TimeRange(
            otio.opentime.RationalTime(0, rate), otio.opentime.RationalTime(240, rate))
        assert mix.range_in_parent() == mix.source_range == mix.media_reference.available_range == expected
        assert mix.duration().rate == rate and video.duration() == expected.duration == timeline.duration()
        assert mix.media_reference.target_url == quote("成片 & mix.mp4")
        print(f"OK browser OTIO {case}, 5 video cuts and 1 full-length audio clip.")


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run without -O to enable verification.")
    if len(sys.argv) > 1:
        check_downloads(Path(sys.argv[1]))
        raise SystemExit(0)
    output = subprocess.check_output(
        ["node", "--experimental-strip-types", "--input-type=module"],
        input=GENERATE, encoding="utf-8", cwd=Path(__file__).resolve().parents[1],
    )
    cases = output.splitlines()
    assert len(cases) == 6
    for case in cases:
        fps, root, native, xml, mixed = json.loads(case)
        video_only = json.loads(mixed)
        video_only["tracks"]["children"].pop()
        assert video_only == json.loads(native)
        for adapter, data, mix in [("otio_json", native, False), ("fcp_xml", xml, False), ("otio_json", mixed, True)]:
            timeline = otio.adapters.read_from_string(data, adapter_name=adapter)
            check(timeline, fps, root, mix)
            if adapter == "otio_json":
                metadata = [clip.metadata["spliceback"] for clip in timeline.tracks[0]]
                assert [item["score"] for item in metadata] == [0.97, None, None, None, None]
                assert [item["manual"] for item in metadata] == [False, False, False, True, True]
                assert metadata[3]["status"] == "kept"
                rewritten = otio.adapters.write_to_string(timeline, adapter_name=adapter)
                check(otio.adapters.read_from_string(rewritten, adapter_name=adapter), fps, root, mix)
            path_type = "POSIX" if root.startswith("/") else "Windows" if root else "relative"
            print(f"OK {adapter} at {fps:g} fps, {path_type} paths, mix={mix}")
