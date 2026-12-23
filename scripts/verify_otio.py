"""Optional integration check. See docs/export.md for the reader versions."""

import json
import math
from pathlib import Path
import subprocess
from urllib.parse import unquote

import opentimelineio as otio


# Exercise the browser serializers themselves. Use UTF-8 pipes to keep this
# independent of the terminal's encoding on Windows.
GENERATE = r"""
import { toOtio, toXmeml } from "./src/core/export.ts";
for (const fps of [24, 30000 / 1001]) {
  const reference = {
    id: "r", name: "final.mp4", width: 1920, height: 1080, fps, frameCount: 60,
  };
  const sources = [{...reference, id: "a", name: "镜头 #1 & 2%.mov", frameCount: 300}];
  const match = {sourceId: "a", sourceStart: 275, score: 0.97};
  const segments = [
    {start: 0, end: 25, status: "matched", match, alternatives: []},
    {start: 25, end: 26, status: "ambiguous", match: null, alternatives: [match]},
    {start: 26, end: 35, status: "missing", match: null, alternatives: []},
    {start: 35, end: 60, status: "matched", match: {...match, sourceStart: 3, manual: true}, alternatives: []},
  ];
  for (const root of ["", "C:\\素材 A"]) {
    const edit = {reference, sources, segments};
    console.log(JSON.stringify([fps, root, toOtio(edit, root), toXmeml(edit, root)]));
  }
}
"""


def check(timeline, fps, root):
    def expect(time, frame):
        assert math.isclose(time.rate, fps) and time.value == frame, (time, fps, frame)

    expect(timeline.global_start_time, 0)
    expect(timeline.duration(), 60)
    assert len(timeline.tracks) == 1
    track = timeline.tracks[0]
    assert track.kind == otio.schema.TrackKind.Video
    camera = "镜头 #1 & 2%.mov"
    expected = [
        (0, 25, 275, 300, camera, ""),
        (25, 1, 25, 60, "final.mp4", "[AMBIGUOUS] "),
        (26, 9, 26, 60, "final.mp4", "[MISSING] "),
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
        assert unquote(media.target_url) == ("file:///C:/素材 A/" if root else "") + filename


if __name__ == "__main__":
    output = subprocess.check_output(
        ["node", "--experimental-strip-types", "--input-type=module"],
        input=GENERATE, encoding="utf-8", cwd=Path(__file__).resolve().parents[1],
    )
    cases = output.splitlines()
    assert len(cases) == 4
    for case in cases:
        fps, root, native, xml = json.loads(case)
        for adapter, data in [("otio_json", native), ("fcp_xml", xml)]:
            timeline = otio.adapters.read_from_string(data, adapter_name=adapter)
            check(timeline, fps, root)
            if adapter == "otio_json":
                metadata = [clip.metadata["spliceback"] for clip in timeline.tracks[0]]
                assert [item["score"] for item in metadata] == [0.97, None, None, None]
                assert [item["manual"] for item in metadata] == [False, False, False, True]
            print(f"OK {adapter} at {fps:g} fps, {'absolute' if root else 'relative'} paths")
