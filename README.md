# SpliceBack

**Lost your editing project?** Turn one finished video into editable shots. If you still have the original recordings, SpliceBack can also find the source frames and bring back footage you cut. Runs locally in desktop Chrome and Edge.

[**Pick the opening shot →**](https://spikeyang1030-maker.github.io/spliceback/start/#en) Watch the same ten seconds four ways. Download the MP4 and matching Shotcut project.

[![Shanghai at night, geese, a railway and city lights. Pick a shot to start the film.](docs/reveal/shots.jpg)](https://spikeyang1030-maker.github.io/spliceback/start/#en)

[**Use my footage →**](https://spikeyang1030-maker.github.io/spliceback/local/#en) · [Offline editor ZIP](https://spikeyang1030-maker.github.io/spliceback/local/SpliceBack-Local.zip) · [中文说明](README.zh-CN.md)

| What do you still have? | Try it in the browser |
| --- | --- |
| One finished MP4 | [Move the geese to the start](https://spikeyang1030-maker.github.io/spliceback/split/?order=1#en) and save a silent MP4. [Download the example project](https://spikeyang1030-maker.github.io/spliceback/split/SpliceBack-shots.zip) |
| A folder of numbered files | [Find the finished movie](https://spikeyang1030-maker.github.io/spliceback/find/#en) by comparing the footage. |
| A vertical edit and its wide takes | [Reveal the missing sides](https://spikeyang1030-maker.github.io/spliceback/reveal/#en) and recover frames before a cut. |

**Bring back two seconds.** [Open a frame that was cut](https://spikeyang1030-maker.github.io/spliceback/reveal/?f=55&source=4#en). The geese enter the edit at source frame 52. The link starts at frame 4. In desktop Chrome or Edge, click **Add 48 frames at the start**. The editor recovers the cuts from the footage. Click **Make silent MP4** to turn the 10-second edit into a 12-second movie.

[Download the edit, recordings and two Shotcut projects](https://spikeyang1030-maker.github.io/spliceback/reveal/SpliceBack-timeline.zip) (7.1 MiB). Unzip and open `portrait.mlt` or `wide.mlt` to inspect the same four shots in either aspect ratio.

[![A vertical edit beside the original wide shot of a goose family. The estimated crop and four recovered cuts appear in the browser.](docs/landscape-en.jpg)](https://spikeyang1030-maker.github.io/spliceback/reveal/#en)

[**Download the latest release**](https://github.com/spikeyang1030-maker/spliceback/releases/latest) · Choose `SpliceBack-Local.zip` for your own footage. The offline examples in 0.7.0 are `Split` for one movie, `Find` for four unnamed clips and `Wide` for portrait recovery. See [how mixed SDR clips are exported](docs/cut.md#colour-in-mp4-exports).

<details>
<summary>More examples and limits · reframing, moving crops, 4K and missing footage</summary>

To run the recovery yourself, open the [desktop demo](https://spikeyang1030-maker.github.io/spliceback/wide/#en) in Chrome or Edge. Pick shot **02**, then choose **Make wide MP4 → Make silent MP4** to recover all four shots in 16:9.

**[Put the other goose in the shot →](https://spikeyang1030-maker.github.io/spliceback/wide/?reframe=1#en)** Click **Try the other goose** and scrub forward. Click anywhere on the original to choose your own subject. Export a new silent 9:16 MP4 or an editable Shotcut project, all in desktop Chrome or Edge. [How it works and what changes](docs/landscape.md#reframe-a-shot-in-the-browser)

**[Open a comparison made in the editor →](https://spikeyang1030-maker.github.io/spliceback/compare/#en)** Drag across shot 02, then download the same comparison as one HTML file to play offline. To [make your own](docs/landscape.md#make-your-own-interactive-comparison), choose **Export comparison** in the current browser editor. The offline HTML includes both views, even what the crop hides.

[Recover your own portrait edit](https://spikeyang1030-maker.github.io/spliceback/local/?portrait=1#en) from the original 16:9 takes. The first pass looks for a fixed, full-height crop in each shot. All processing stays on your computer. [How it works, footage credits and measured limits](docs/landscape.md)

**Want to change the pan?** [Download the Shotcut project and three original takes](https://spikeyang1030-maker.github.io/spliceback/wide/SpliceBack-portrait.zip) (6.1 MiB). Unzip it, open `portrait.mlt` and click the **V1 track header**. Under **Filters → Size, Position & Rotate**, inspect the keyframes that follow the geese in shot 02. The ten-second edit uses 38 position keys across four shots. You can recreate it entirely from the wide recordings. [Make your own](docs/landscape.md#edit-the-portrait-framing-in-shotcut)

**Using 4K originals?** Open the [desktop preview](https://spikeyang1030-maker.github.io/spliceback/local/?portrait=1#en) or use the offline editor ZIP above. A linked edit can export the full 3840 × 2160 frame for up to 30 seconds at 30 fps. [Test footage and limits](docs/landscape.md#work-with-4k-originals)

**Does the vertical frame move?** [Try the moving crop demo](https://spikeyang1030-maker.github.io/spliceback/wide/?track=1#en). Scrub the second shot and watch the green box follow the geese. Tick the ranges you want, then click **Link selected**. With your own footage, choose **Track moving crops** even if the first search found no links. Use a portrait edit up to 30 seconds with matching 720p, 1080p or 3840 × 2160 UHD takes, all at 23.976, 24, 25, 29.97 or 30 fps. For phone videos with rotation metadata, use the dimensions you see during playback. [Supported sizes and limits](docs/landscape.md#follow-a-moving-crop)

**One recording missing?** In the desktop demo, choose **Try without geese.mp4 → Wide rough cut**. Save a silent MP4 or a Shotcut project with the missing shot still vertical. [Found the file later? Try linking just those 63 frames →](https://spikeyang1030-maker.github.io/spliceback/wide/?find=geese#en)

</details>

## Bring back a sound that got cut

[**Bring back two seconds →**](https://spikeyang1030-maker.github.io/spliceback/cut/sound/) · [18-second demo](https://spikeyang1030-maker.github.io/spliceback/clips/#en) · [Try real footage · 15 MB](https://spikeyang1030-maker.github.io/spliceback/cut/camera/)

Open the sound demo in desktop Chrome or Edge. Turn on the speaker and click **Bring back 2 seconds**. Two taps of the van's horn were sitting in the 48 frames before the cut. [Listen to both versions](https://spikeyang1030-maker.github.io/spliceback/recut/).

Choose **MP4 with take audio** to save the whole twelve-second movie. The browser needs H.264 and AAC encoding. You can also make a silent MP4 or choose **Get project → Use audio from the takes** to keep editing in Shotcut. No upload or account.

<a href="https://spikeyang1030-maker.github.io/spliceback/cut/sound/">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/cut.png">
    <img alt="Find the lighthouse shot in the original take, bring back 48 frames and render a 12-second MP4" src="docs/tour.gif" width="960">
  </picture>
</a>

[SpliceBack 0.7.0](docs/cut.md) handles straight cuts at normal speed. **Review timeline** lets you check where each shot came from. Switch back to **Trim shots** without opening the files again. **Save project** keeps the matches and trims in a [small JSON file](docs/session.md). The demo uses [synthesized sounds](demo/location_sound.py).

[Download the offline app](https://github.com/spikeyang1030-maker/spliceback/releases/latest) · [Review a timeline](https://spikeyang1030-maker.github.io/spliceback/) · [Compare 360p to 720p](https://spikeyang1030-maker.github.io/spliceback/restore/)

**Already edited the podcast?** [Cut the video to your MP3 or WAV →](https://spikeyang1030-maker.github.io/spliceback/audio/) This separate preview matches sound from one camera recording, entirely in the browser.

## Review the recovered timeline

On the [review page](https://spikeyang1030-maker.github.io/spliceback/), pick **shot 05**, then **Before cut** under the right monitor. The finished video stays put. The van jumps back two seconds in the original take.

The demo matches four embedded video files locally. The [answer key](demo/manifest.json) lives outside the app.

**Keep the music at its original timing.** Click the speaker under the left monitor, then play. The [original score](demo/score.py) resolves as the lighthouse appears. Only the finished video contains that music. Select **Keep the finished audio** in the MLT or OTIO export to place it on a separate A1 track.

[**Download the editable example**](https://github.com/spikeyang1030-maker/spliceback/releases/latest/download/SpliceBack-example.zip) and unzip it. We rendered the recovered MLT timeline without the finished video, then moved the last in point back by two seconds. All **288 frames** matched their expected source positions, including 48 frames absent from the original 240-frame edit. [Reproduce this test](docs/export.md#render-the-mlt-project)

Open `road-trip.mlt` for picture only. Open `road-trip-mix.mlt` to keep the soundtrack. Both are also available as OTIO files. Leave the media next to the project.

## Follow an audio edit

You cut pauses and retakes out of an interview in an audio editor. How do you make the same cuts in the original camera footage?

[Try the audio preview](https://spikeyang1030-maker.github.io/spliceback/audio/). It finds shared sound without a transcript or a model download. Pick row **02** and follow the highlighted connection from the camera to the shorter mix. You can adjust the picture and export a Shotcut project. Missing footage stays blank and the finished sound plays continuously.

We made 43 cuts in each of [three spoken recordings](docs/voice-tests.md) and exported MP3s. The tool recovered 41, 42 and 43 joins within one frame. Even the last edit had two extra segments, 28 blank frames and two frames outside that tolerance. Check every cut. [Audio guide and limitations](docs/audio.md)

## Only a low-resolution copy survived?

[**Drag the divider across Shanghai at night**](https://spikeyang1030-maker.github.io/spliceback/restore/). The 360p movie supplies the cut order. The 720p picture comes from the original takes, rendered through the recovered Shotcut / MLT project. Three examples from a [three-minute test](docs/long-edit.md) show where the detail came from.

Try the same workflow with the small [example ZIP](https://github.com/spikeyang1030-maker/spliceback/releases/latest/download/SpliceBack-example.zip). Choose `proxy.mp4` as the finished edit and `mesa.mp4`, `alpine.mp4` and `moonrise.mp4` as sources. Recover the timeline, export to **Shotcut / MLT** and select **Use original footage resolution**. The dialog tells you how much of the movie still depends on the lower-resolution copy. [Resolution options and limits](docs/export.md#use-the-original-resolution)

## Recover your own cut

**Only have one video?** [Open the 10-second exercise](https://spikeyang1030-maker.github.io/spliceback/split/#en) or drop one movie onto **Open videos together**. Check the frames on either side of each cut. Green marks will split the picture. Orange suggestions need confirmation. Choose **Reorder shots**, drag a shot to its new position, then **Make silent MP4**. Export the project beside your original video. This creates an editable timeline using the footage still in the file. [Measurements, failure cases and export formats](docs/split.md)

**[Continue on another computer · preview →](https://spikeyang1030-maker.github.io/spliceback/resume/?order=1#en)** Move the geese to the start and choose **Save progress**. That edit fits in 258 bytes. Reopen the same demo and choose **Load progress**. For your own footage, keep the original movie with the JSON. [How to resume](docs/split.md#resume-a-single-video-edit)

[![A family of geese moves to the start of a four-shot edit. Download a silent MP4 or keep the shots editable.](docs/order-en.jpg)](https://spikeyang1030-maker.github.io/spliceback/split/?order=1#en)

**Not sure which file is the finished movie?** [Try four unlabeled videos](https://spikeyang1030-maker.github.io/spliceback/find/#en). Click the suggested source names to preview matching sequences, then confirm the edit. For your own files, choose **Open videos together** in the Local preview. You can always override the suggestion. [What the picture search checks and when it abstains](docs/discovery.md)

[Open the editor](https://spikeyang1030-maker.github.io/spliceback/local/#en) in desktop Chrome or Edge. To work offline, [download the ZIP](https://spikeyang1030-maker.github.io/spliceback/local/SpliceBack-Local.zip) (about 350 kB), extract it and open `SpliceBack-Local.html`. It includes no sample videos. You can disconnect before opening it.

1. To skip file identification, drop in one finished video, then the original takes in any order. Use unique filenames. For a 9:16 crop from 16:9 takes, select **Recover landscape from a portrait edit**.
   Use **Check files** to see the displayed size and frame rate of each file before decoding. **Recover timeline** also checks a new selection automatically. If the export runs at 29.97 fps and two takes run at 25 and 30, both appear at the top. Remove them from the list, undo the removal, or try decoding as selected. Nothing on disk changes. A short clip can have several possible rates. The editor leaves conflicting choices to you.
2. Select **Recover timeline**. Click a shot to compare both monitors. Use Space to play, the left and right arrow keys to step, and Shift with those arrows to jump between shots.
3. Use **Next unresolved** to review uncertain matches. Scrub both frames together, toggle **Difference**, or adjust the source in point. **Split here** divides a shot at the playhead. Undo keeps the last 50 changes.
   In the online editor, **Apply & next** confirms just this choice and opens the next pending shot. [Motion can affect the order of suggestions](docs/long-edit.md#which-suggestion-comes-first). The percentage measures visual similarity.
   Choose **Use the finished export → Apply to shot** to keep a section as it is and remove it from the review queue. You can still change it later.
4. **Save project** downloads an [editable review session](docs/session.md). Keep the JSON and all your videos. On the start page, choose **Open a saved project** and select them again to resume without matching. For a bundled example, use its original demo or supply the matching files.
5. For the original timing, choose **Export timeline**. Missing and unconfirmed shots keep their exact interval of the finished video. Check every cut before finishing.
6. Once every shot has a source, choose **Trim shots** to change durations. Use **Get project** in this view to export the new timing.

| Format | What you get |
| --- | --- |
| OpenTimelineIO | A video track with media references, source ranges and per-shot metadata |
| Shotcut / MLT | An editable video playlist with full-length sources and trim handles |
| Final Cut Pro 7 XML | Legacy `xmeml` v5 interchange for editors that support it |
| CSV | A shot list with zero-based, end-exclusive frame ranges |

Timeline files link to local media. You may need to relink by filename. [Try a real edit in Shotcut](docs/export.md#split-save-and-reopen-in-shotcut) with the example ZIP. We opened the recovered project, split a shot, saved, quit, then opened it again and split another shot. The five clips became seven while the soundtrack stayed in one piece.

Independent readers checked OTIO and FCP 7 XML. Imports into Premiere Pro and Resolve still need hands-on testing. [Export guide](docs/export.md)

## What works

- **One video track, straight cuts, normal speed.** All files must share one constant frame rate and start at timestamp zero. Repeated shots, reordered footage and jumps inside a take are supported.
- **MP4, MOV and WebM** depend on the browser's native decoders. Try H.264 MP4 first. Up to 128 source files and 120,000 total frames including the finished video, about 83 minutes combined at 24 fps.
- **Trimmed in a camera app?** Some MP4 and MOV files keep the frames you cut away. SpliceBack follows one normal-speed video edit on frame boundaries when it builds or reopens a timeline. For multiple ranges, gaps or speed changes, export the visible section as a new constant-rate MP4 first. If an older project counted hidden frames, recover it again from the videos.
- **Trimmed MP4.** Render at the resolution of the takes. The [4K preview](docs/landscape.md#work-with-4k-originals) supports 3840 × 2160 at up to 30 fps for 30 seconds. Smaller exports can run up to 120 seconds. To include their sound, each take used needs one continuous mono or stereo AAC-LC track at 44.1 or 48 kHz. [Limits and synchronization tests](docs/cut.md#export-a-movie-with-take-audio)
- **Optional finished mix.** MLT and OTIO can reference one continuous, aligned mono or stereo AAC-LC track from the finished MP4 or MOV. Keep the finished video available. Voices, music and sound effects stay together. [Requirements and sync checks](docs/export.md#keep-the-finished-mix)
- The project does not recreate effects, transitions, retiming, source timecode or layers. Identical takes, static scenes, one- or two-frame inserts, crops and heavy grading are difficult. Even high similarity can be wrong.

## How it finds the original

A shot has a simple invariant. If export frame 42 corresponds to source frame 82, frame 43 should line up with frame 83. SpliceBack searches for stretches of that relationship.

A Web Worker decodes each file with WebCodecs, builds two spatial indexes of small RGB grids, then votes for source files and frame offsets. A Viterbi pass chooses a continuous sequence of matches and gaps. A second check compares competing placements and looks for evidence of motion. Uncertain shots stay open for review.

## How much still needs a human?

In a [three-minute test](docs/long-edit.md), we used a new arrangement of nine familiar recordings after fixing the matching rules. At 720p, **63 of 72 shots** had the exact source, in point and boundaries. At 360p that fell to **42 of 72**. The app found all 71 true cuts at both sizes, plus 2 extra cuts at 720p and 11 at 360p. Repeating motion can be especially hard to place.

More conservative matching also left more frames unresolved in our shorter tests. Check every shot, even one with a high similarity score.

[**Can you spot the missing frame?**](https://spikeyang1030-maker.github.io/spliceback/jumps/#en) Run two matchers on a 6.7-second shot. [Full jump test](docs/jumps.md)

Across two new 720p edits of the same nine recordings, **0.6.0** recovered 112 of 144 shots exactly, up from 81 with 0.5.0. Wrong automatic links dropped from 150 frames to one. Pending frames fell from 1,707 to 1,230 across 28 pieces, up from 18 pieces. The new check requires equal frame dimensions.

[**Did the clock skip a frame?**](https://spikeyang1030-maker.github.io/spliceback/join/#en) Try **Review together** in the preview. Step through a suspected cut, link the original shot and add two seconds. In three new 360p edits, accepting all eight suggestions linked 755 more frames correctly. The 119 existing wrong links remained. [Inspect the test and its limits](docs/joins.md)

[Short edits](docs/validation.md) · [Development fixtures](docs/field.md) · [Algorithm](docs/matching.md) · [How the animation was made](demo/README.md)

## Local processing

The downloadable HTML contains the app, worker, licenses and demo. Open it directly with the network disconnected. No server, account, API key or model download is needed. Video files stay in memory on your device. Reloading clears the session. The hosted version first downloads the same app from GitHub Pages.

## Build and test

Use Node.js 24 and npm. The browser tests use an installed copy of Google Chrome for H.264 support.

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run build
node scripts/verify_local.mjs
npm run test:browser
```

To build only the editor and ZIP without reading any media, run `npm run build -- --local-only` after installing dependencies. Open `dist/SpliceBack-Local.html`. The full build also produces `dist/SpliceBack.html` with an example. The optional [field tests](docs/field.md) and [format readback](docs/export.md#reproduce-the-checks) use Python. The build itself needs no Python packages.

## Contributing

A small reproducible clip with known cut positions is especially useful. [Describe the failure](CONTRIBUTING.md) without sharing private footage. Reports from actual editing software are welcome.

SpliceBack was built with OpenAI Codex under the repository owner's direction. Codex produced the implementation, tests, documentation and procedural demo. [MIT license](LICENSE) · [Third-party notices](THIRD_PARTY.md)
