# Taking a cut list into an editor

Keep the finished reference video and the source footage. The exports contain
links and edit decisions only. Each file needs a unique name, even across folders.

| File | Use |
| --- | --- |
| `.otio` | Editable OpenTimelineIO sequence for importers that understand `Clip.2`. Clip metadata under `spliceback` records the status and selected take's similarity score. |
| `.xml` | Legacy Final Cut Pro 7 XML (`xmeml` version 5). Try the legacy XML import in Premiere Pro or DaVinci Resolve. Modern Final Cut Pro uses a different format, FCPXML. |
| `.csv` | Review the timeline and source frame ranges, actual media names and scores in a spreadsheet. |

## Link the media

For the best chance of automatic linking, put the media together and enter
the folder's **absolute local path** on the editing computer before exporting.
For example, use `D:\Project Files\Day 1`, `/Volumes/Rushes/Day 1` or
`/home/editor/rushes`. SpliceBack appends each filename and encodes the result
as a file URL. Enter the plain folder path, including spaces. Drive-letter and
POSIX paths are supported. UNC shares and pre-encoded URLs are unsupported.
The folder is recorded in both timeline files, so check it before sharing.

With the folder blank, both timelines use relative, percent-encoded filenames.
Try saving the timeline next to the media. If an editor reports offline clips,
relink by filename, including the reference. The [Apple pathurl specification](https://developer.apple.com/library/archive/documentation/AppleApplications/Reference/FinalCutPro_XML/Elements/Elements.html)
requires absolute local URLs. A strict XML importer may reject relative paths.
In that case, supply an absolute folder and export again.

## Check the result

Import at the reference frame rate. The sequence has one video track with
normal-speed hard cuts. All media use the same constant frame rate. Frame 0
is the first decoded frame of each file. Source timecode offsets, audio,
transitions, effects, transforms and speed changes are outside the export.
XML assumes progressive, square-pixel video with zero-based non-drop timecode.
It uses an integer timebase and the NTSC flag for rates such as 30000/1001.
Check framing when sources have different dimensions.

The CSV columns `timeline_in`, `timeline_out`, `source_in` and `source_out` use
zero-based frames with **exclusive out points**. A row covering frames
`[25, 26)` plays one frame. Compare the first and last frames of each cut
against the finished video after relinking.

* **matched** uses the selected source. Automatic matches include a visual
  similarity score from 0 to 1. It is not a probability. Manual placements
  have an empty score and set `manual` to `true` in the OTIO clip metadata.
* **ambiguous** and **missing** keep the corresponding reference frames.
  Look for `[AMBIGUOUS]` and `[MISSING]` in clip names. These rows have no
  score. Review them before replacing any footage.

Import CSV as UTF-8, comma-delimited text. To discourage spreadsheet formula
execution, the CSV writer prefixes formula-like filenames with an apostrophe.
The timeline files retain the original names.

## Reproduce the checks

Run the TypeScript tests with Node 24 from the repository root.

```sh
node --experimental-strip-types --test tests/export.test.ts
```

For an independent readback, use Python 3.12 in a virtual environment with
Node 24 on the path. These packages are only needed for this verification.

```sh
python -m pip install opentimelineio==0.18.1 otio-fcp-adapter==1.0.0
python scripts/verify_otio.py
```

The script generates edits at 24 and 30000/1001 fps with relative and absolute
paths. It reads both serialized formats with the [OpenTimelineIO readers](https://github.com/AcademySoftwareFoundation/OpenTimelineIO/blob/main/docs/tutorials/adapters.md),
including the [FCP 7 XML adapter](https://github.com/OpenTimelineIO/otio-fcp-adapter).
It checks track count, cut positions, source ranges, available frames, labels
and URLs. This exercises the interchange files without opening any footage.
Import and media linking in Premiere Pro and Resolve remain unverified.
