# Taking a cut list into an editor

Keep the finished reference video and the source footage. The exports contain
links and edit decisions only. Each file needs a unique name, even across folders.

| File | Use |
| --- | --- |
| `.otio` | Editable OpenTimelineIO sequence for importers that understand `Clip.2`. Clip metadata under `spliceback` records the status and selected take's similarity score. |
| `.xml` | Legacy Final Cut Pro 7 XML (`xmeml` version 5). Try the legacy XML import in Premiere Pro or DaVinci Resolve. Modern Final Cut Pro uses a different format, FCPXML. |
| `.mlt` | Shotcut / MLT project with a video playlist, background and reusable full-length source chains. A [render test](#render-the-mlt-project) also verifies that an in point can move earlier. |
| `.csv` | Review the timeline and source frame ranges, actual media names and scores in a spreadsheet. |

## Link the media

For the best chance of automatic linking, put the media together and enter
the folder's **absolute local path** on the editing computer before exporting.
For example, use `D:\Project Files\Day 1`, `/Volumes/Rushes/Day 1` or
`/home/editor/rushes`. SpliceBack appends each filename. OTIO and XML use
file URLs. MLT uses filesystem paths. Enter the plain folder path, including spaces. Drive-letter and
POSIX paths are supported. UNC shares and pre-encoded URLs are unsupported.
The folder is recorded in exported projects, so check it before sharing.

With the folder blank, OTIO and FCP 7 XML use relative, percent-encoded filenames.
Try saving the timeline next to the media. If an editor reports offline clips,
relink by filename, including the reference. The [Apple pathurl specification](https://developer.apple.com/library/archive/documentation/AppleApplications/Reference/FinalCutPro_XML/Elements/Elements.html)
requires absolute local URLs. A strict XML importer may reject relative paths.
In that case, supply an absolute folder and export again.

## Check the result

Import at the reference frame rate. The sequence has one video track with
normal-speed hard cuts. All media use the same constant frame rate. Frame 0
is the first decoded frame of each file. Source timecode offsets, separate sound stems,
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
* **kept** means you chose to use the finished video for this shot. Keep the
  reference file available even when the review queue is empty. OTIO and
  FCP 7 XML label the clip `[KEPT]`. OTIO records a manual choice with no score.
* **ambiguous** and **missing** keep the corresponding reference frames.
  Look for `[AMBIGUOUS]` and `[MISSING]` in OTIO or FCP 7 XML clip names.
  MLT uses the reference filename. Check CSV status for the reason. These rows have no
  score. Review them before replacing any footage.

Import CSV as UTF-8, comma-delimited text. To discourage spreadsheet formula
execution, the CSV writer prefixes formula-like filenames with an apostrophe.
The timeline files retain the original names.

## Use the original resolution

If the only finished copy is a low-resolution preview, choose **Export
timeline → Shotcut / MLT → Use original footage resolution for the project**.
The project defaults to the finished size each time you open the dialog.
The option appears if the linked takes all have the same higher resolution
and exactly the same aspect ratio as the finished copy. Unused takes and
unselected suggestions have no effect. At least one shot must be linked.

The dialog shows how many frames and seconds come from each version.
Every missing, unconfirmed or explicitly kept shot still uses the lower
resolution movie. MLT fits these frames to the project size. FCP 7 XML
offers the option only when every shot is linked, since importers can
handle scaling differently. OTIO and CSV keep the same source ranges.
Verify framing, color, subtitles and effects before delivering.

Try it with the [example archive](https://github.com/spikeyang1030-maker/spliceback/releases/latest/download/SpliceBack-example.zip).
Select `proxy.mp4` as the finished video and only `alpine.mp4`, `mesa.mp4`
and `moonrise.mp4` as sources. Leave `reference.mp4` out. The five linked
shots let you build a 640 × 360 project from a 320 × 180 movie. Compare
with `restored.mlt`, which also uses the proxy soundtrack, or `restored.xml`
for picture only. The [live-action comparison](long-edit.md) uses different
media and a longer, only partially recovered edit.

### Check the pixels

Run `npm run example` after building, then use the same Python environment
and MLT executable as the [audio check](#verify-independent-tracks).

```sh
python scripts/verify_size.py make .cache/size
node scripts/verify_size.mjs .cache/size --pack
python scripts/verify_size.py check .cache/size
```

The [browser check](../scripts/verify_size.mjs) exports default and
original-size projects, then deliberately keeps the last shot from the
proxy. The optional `--pack` adds the proxy and two restored projects
to the example ZIP. The [render check](../scripts/verify_size.py)
compares horizontal changes in luma against both the decoded source and
the enlarged proxy. The first MLT render should use the original takes
for all 240 frames. The second should use them for 184 frames, then the
proxy for 56. Both renders also undergo the audio check. The XML test
reads the sequence sizes, media paths and trim points without rendering.

## Keep the finished mix

Choose **Export timeline**, select **Shotcut / MLT** or **OpenTimelineIO**,
then check **Keep the finished audio**. A1 is one continuous clip pointing
to the finished file. V1 still uses the original takes where available.
Leave the box clear for picture only. The speaker in the preview is
independent of this choice. XML exports one video track. CSV lists shots.

Keep the finished video next to the media, even when every shot is linked.
Listen after relinking. The audio stays together when you change a source
in point. If you insert, remove or move time in the edit, adjust sound to
match. There is no automatic separation of voices and music.

The option requires a single continuous mono or stereo AAC-LC track at
44.1 or 48 kHz in a non-fragmented MP4 or MOV. The app checks the packet
grid and the movie's track duration and edit list. One normal-speed edit
is supported. The timing check allows one 1,024-sample AAC preroll packet
and final padding, with about one millisecond for container rounding.
A track with several edits, a gap, a shortened presentation or an unknown
layout leaves video export available. Timing checks cannot detect silence
or lip-sync problems already present in the source.

### Verify independent tracks

After building and packaging the example as below, install the Python
packages used in the OTIO and MLT checks plus `imageio-ffmpeg==0.8.2`.
The following commands create synthetic test footage in a scratch directory.
Use a fresh location. Repeating the commands replaces generated files there.

```sh
python scripts/verify_mix.py make .cache/mix
node scripts/verify_mix.mjs
python scripts/verify_otio.py .cache/mix
python scripts/verify_mix.py check .cache/mix
```

The [browser test](../scripts/verify_mix.mjs) imports the files offline,
downloads the projects and reopens a review with its media in reverse
order. It also covers files with short or trimmed audio, multiple tracks,
surround sound and an audio-first 44.1 kHz stream. One negative example
stores ten seconds of audio but plays only five via an edit list.

The [render test](../scripts/verify_mix.py) uses the sample score and two
calibration signals. Each camera has different sound so an accidental mix
is measurable. It renders once, then advances every V1 source in point by
one frame without moving A1. It identifies each rendered frame against the
sources and compares each output channel with a separate decode of the
finished soundtrack over one window per video frame.

The end of the score fades almost to silence. Ubuntu's MLT 7.22 renderer
produced 16-bit rounding in that last window, even with a float output codec.
If the relative gain or correlation check fails, every sample of that
window must exactly match the reference rounded to signed 16-bit PCM.
The zero-lag and peak-error requirements still apply.

| Input | Frames per render | Samples per output channel | Measured lag |
| --- | ---: | ---: | ---: |
| Demo score, stereo, 24 fps | 240 | 480,000 | 0 samples |
| Stereo calibration, 24 fps | 240 | 480,000 | 0 samples |
| Mono calibration, 30000/1001 fps | 240 | 384,384 | 0 samples |

All six renders on Windows with MLT 7.43.0 matched the expected pictures.
Stereo gain was 1. Mono was distributed across the two output channels
at gain 0.707107 each. Some AAC decodes logged a discarded-sample timestamp
warning at the tail. The output counts and measured alignment still passed.
These checks cover the tested files and engine. The OTIO test verifies
track structure and media references with a separate reader.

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

## Render the MLT project

The [MLT XML](https://www.mltframework.org/docs/mltxml/) writer uses plain
file paths and inclusive out points. It sets [Shotcut annotations](https://www.shotcut.org/notes/mltxml-annotations/)
for the project and video track. Place the project in the media folder or
provide its absolute path on export. The profile uses progressive video,
square pixels and Rec. 709. The writer does not restore original
color metadata or source timecode.

The optional integration test requires installed Chrome, Python with
PyAV, Pillow and NumPy, and the MLT command-line renderer `melt`. From the
repository root, run the following in a virtual environment.

```sh
npm run build
node scripts/verify_browser.mjs --pack
python -m pip install av==19.1.0 Pillow==13.0.0 numpy==2.5.5
python scripts/verify_mlt.py
```

If needed, pass the path to an installed `melt` executable as the final
argument. The [script](../scripts/verify_mlt.py) runs it from the project
folder with a relative filename. This avoids a Windows path issue where
starting the CLI outside a non-ASCII project directory produced black
frames despite a successful exit code.

On Windows with MLT 7.43.0 from Shotcut 26.11.15, we rendered the actual
browser export and then moved the final shot's in point from 62 to 14.
The reference video was **absent** from the render folder. The script
resized every output frame to 32 × 18 and identified its nearest original
among all 504 source frames. All 240 positions agreed on the first run
and all 288 agreed after the trim. None of the additional 48 source frames
occurs in the finished edit. This trim was made in the project XML. The
[desktop test](#split-save-and-reopen-in-shotcut) below uses the editor itself.

### Compare the two renders

[Watch both cuts](https://spikeyang1030-maker.github.io/spliceback/recut/) from
one second before the final edit. The highlighted section in the longer
version shows source frames 14 through 61, inclusive. The player uses two
pre-rendered MP4s. It does not run the matching algorithm.

The player now has [two versions with source sound](cut.md#verify-the-sound-and-the-picture).
To reproduce their picture-only counterparts, run the commands above to
package the example, then use the same MLT executable and Python environment.

```sh
python scripts/render_proof.py /path/to/melt --output .cache/recut
node scripts/verify_recut.mjs
```

The first command creates H.264 copies with short keyframe intervals, checks
all 528 frame positions and saves the poster from the first lighthouse frame.
Use an empty output directory. The second tests the [published player
files](recut/) in offline Chrome, including the bounds of the new footage,
seeking, language switching and narrow layouts.

## Split, save and reopen in Shotcut

We [tested the 0.4.0 exercise](https://github.com/spikeyang1030-maker/spliceback/actions/runs/51421170811)
in two Linux desktop builds. Both reported seven video clips and one
continuous audio clip after the following edits.

1. Unzip the [0.4.0 exercise](https://github.com/spikeyang1030-maker/spliceback/releases/download/v0.4.0/SpliceBack-example.zip).
   Duplicate `restored.mlt` in the same folder and open the copy as a project
   in [Shotcut](https://shotcut.org/download/). Keep all four linked videos
   beside it. V1 should show five clips. A1 is the uninterrupted music from
   `proxy.mp4`.
2. Select **V1**, pause, then press **Home** and **Page Down** to go to
   one second. Press **S** to split only the picture. Save and quit.
3. Reopen the saved project. Check that the first shot is still in two
   pieces. Seek to nine seconds, select **V1** and split again. Save.

| After | V1 clips | New cuts, zero-based frames | A1 clips |
| --- | ---: | --- | ---: |
| Opening | 5 | None | 1 |
| First save | 6 | 24 | 1 |
| Reopening and saving again | 7 | 24 and 216 | 1 |

![Shotcut at nine seconds with seven clips on V1 and one continuous waveform on A1](shotcut.png)

The screenshot shows [Shotcut](https://shotcut.org/) 24.04.01 after saving.
The red desert at the start and the lighthouse at the end each have a new cut.

The movie still lasts ten seconds. [Shift+S splits all
tracks](https://www.shotcut.org/howtos/keyboard-shortcuts/), so use **S**.
If you get one large clip, open the project through **File → Open** instead
of adding it as media to another project.

### Reproduce the desktop check

The [workflow](../.github/workflows/shotcut.yml) verifies the published ZIP
digest, opens the actual editor on a private Linux display and takes
screenshots before and after each split. It launches a new Shotcut process
for the second edit. The test does not send keys to your normal display.

On Ubuntu 24.04, install the desktop packages listed in the workflow. Use a
Python virtual environment in the repository root and pass the downloaded
ZIP to the script. Only test projects from a trusted source.

```sh
python -m pip install av==19.1.0 Pillow==13.0.0 numpy==2.5.5
python -m unittest discover -s tests -p test_check_shotcut.py
bash scripts/verify_shotcut.sh /path/to/SpliceBack-example.zip
```

The [project check](../scripts/check_shotcut.py) follows the active tracks
through the editor's new IDs and millisecond timecodes. Each of the 240
timeline frames must still point to the expected take and source frame.
The only new cuts must be inside the first and last shots. A1 must still
point to the complete proxy soundtrack.

The [render check](../scripts/verify_size.py) then runs the same `melt`
executable on the untouched project and both saves. It checks all frames
against the originals and the enlarged proxy. The two saves must produce
identical decoded audio. Each must also match the untouched render or
the exact [MLT 7.22 integer conversion](https://github.com/mltframework/mlt/blob/v7.22.0/src/modules/core/filter_audioconvert.c#L333-L345)
of the signal. The check applies one rule to all 960,000 samples, including
the quiet fade. A separate comparison with the decoded AAC checks for zero
lag in each video-frame window and peak error below 0.0002.

| Editor version in saved project | MLT 7.22 render of both saves | Largest absolute error vs decoded AAC |
| --- | --- | ---: |
| 24.04.01 | Exact integer conversion of the AAC decode | 0.00005049 |
| 26.11.15 | Exact integer conversion of the unedited PCM render | 0.00004578 |

The newer editor adds a track level meter. For these projects, the Linux
renderer produced the values above with `trunc(32767 × sample) / 32768`.
Timing matched in every window. The renderer logged timestamp warnings,
so the test also checks decoded presentation times and sample counts.
These results cover the ten-second example. Offline-media relinking, effects
and editing in the Windows and macOS apps remain untested.
