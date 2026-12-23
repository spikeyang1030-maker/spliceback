# SpliceBack

**Lost the edit but still have the render and the rushes?** SpliceBack finds where each shot came from and rebuilds a video track you can trim again.

[**Try it in your browser →**](https://spikeyang1030-maker.github.io/spliceback/) · [Watch the two cuts](https://spikeyang1030-maker.github.io/spliceback/recut/) · [Offline HTML](https://github.com/spikeyang1030-maker/spliceback/releases/latest/download/SpliceBack.html) · [中文说明](README.zh-CN.md)

<a href="https://spikeyang1030-maker.github.io/spliceback/">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/timeline.png">
    <img alt="Jump between recovered shots, then look two seconds before the lighthouse cut" src="docs/tour.gif" width="960">
  </picture>
</a>

## See what the final video left out

Open the demo in desktop Chrome or Edge. Pick **shot 05**, then **Before cut** under the right monitor. The finished video stays put. The van jumps back two seconds in the original take.

The demo matches four embedded video files locally. The [answer key](demo/manifest.json) lives outside the app.

**Keep the music while you recut.** Click the speaker under the left monitor, then play. The [original score](demo/score.py) resolves as the lighthouse appears. Only the finished video contains that music. Select **Keep the finished audio** in the MLT or OTIO export to place it on a separate A1 track.

[**Download the editable example**](https://github.com/spikeyang1030-maker/spliceback/releases/latest/download/SpliceBack-example.zip) and unzip it. We rendered the recovered MLT timeline without the finished video, then moved the last in point back by two seconds. All **288 frames** matched their expected source positions, including 48 frames absent from the original 240-frame edit. [Reproduce this test](docs/export.md#render-the-mlt-project)

Open `road-trip.mlt` for picture only. Open `road-trip-mix.mlt` to keep the soundtrack. Both are also available as OTIO files. Leave the media next to the project.

## Recover your own cut

1. Choose **Open footage**. Drop in the finished video, then the original takes in any order. Use unique filenames.
2. Select **Recover timeline**. Click a shot to compare both monitors. Use Space to play and the arrow keys to step.
3. Use **Next unresolved** to review uncertain matches. Scrub both frames together, toggle **Difference**, or adjust the source in point. **Split here** divides a shot at the playhead. Undo keeps the last 50 changes.
   Choose **Use the finished export → Apply to shot** to keep a section as it is and remove it from the review queue. You can still change it later.
4. **Save project** downloads an [editable review session](docs/session.md). Reopen it with the same videos to resume without matching again.
5. Choose **Export timeline**. Missing and unconfirmed shots keep their exact interval of the finished video. Check every cut before finishing.

| Format | What you get |
| --- | --- |
| OpenTimelineIO | A video track with media references, source ranges and per-shot metadata |
| Shotcut / MLT | An editable video playlist with full-length sources and trim handles |
| Final Cut Pro 7 XML | Legacy `xmeml` v5 interchange for editors that support it |
| CSV | A shot list with zero-based, end-exclusive frame ranges |

Timeline files link to local media. You may need to relink by filename. We verified OTIO and FCP 7 XML with independent readers and rendered MLT with Shotcut's command-line engine. Editing in Shotcut's graphical interface and importing into Premiere Pro or Resolve still need hands-on testing. [Export guide](docs/export.md)

## What works

- **One video track, straight cuts, normal speed.** All files must share one constant frame rate and start at timestamp zero. Repeated shots, reordered footage and jumps inside a take are supported.
- **MP4, MOV and WebM** depend on the browser's native decoders. Try H.264 MP4 first. Up to 128 source files and 120,000 total frames including the finished video, about 83 minutes combined at 24 fps.
- **Optional finished mix.** MLT and OTIO can reference one continuous, aligned mono or stereo AAC-LC track from the finished MP4 or MOV. Keep the finished video available. Voices, music and sound effects stay together. [Requirements and sync checks](docs/export.md#keep-the-finished-mix)
- The project does not recreate effects, transitions, retiming, source timecode or layers. Identical takes, static scenes, one- or two-frame inserts, crops and heavy grading are difficult. Even high similarity can be wrong.

## How it finds the original

A shot has a simple invariant. If export frame 42 corresponds to source frame 82, frame 43 should line up with frame 83. SpliceBack searches for stretches of that relationship.

A Web Worker decodes each file with WebCodecs, builds two spatial indexes of small RGB grids, then votes for source files and frame offsets. A Viterbi pass chooses a continuous sequence of matches and gaps. A second check compares competing placements and looks for evidence of motion. Uncertain shots stay open for review.

## How much still needs a human?

We tested 12 edits of six recordings kept separate from algorithm development. At normal quality, 2,853 of 3,343 frames were linked to the exact source frame. On smaller, heavily compressed copies, 2,254 were linked correctly. In both cases the remaining frames needed review. **Every edit had at least one unresolved section.** A repeating pendulum was particularly difficult.

[Independent recordings](docs/validation.md) · [Development fixtures](docs/field.md) · [Algorithm](docs/matching.md) · [How the animation was made](demo/README.md)

## Local processing

The downloadable HTML contains the app, worker, licenses and demo. Open it directly with the network disconnected. No server, account, API key or model download is needed. Video files stay in memory on your device. Reloading clears the session. The hosted version first downloads the same app from GitHub Pages.

## Build and test

Use Node.js 24 and npm. The browser tests use an installed copy of Google Chrome for H.264 support.

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run build
npm run test:browser
```

Open `dist/SpliceBack.html` or run `npm run dev` after building. The optional [field tests](docs/field.md) and [format readback](docs/export.md#reproduce-the-checks) use Python. The build itself needs no Python packages.

## Contributing

A small reproducible clip with known cut positions is especially useful. [Describe the failure](CONTRIBUTING.md) without sharing private footage. Reports from actual editing software are welcome.

SpliceBack was built with OpenAI Codex under the repository owner's direction. Codex produced the implementation, tests, documentation and procedural demo. [MIT license](LICENSE) · [Third-party notices](THIRD_PARTY.md)
