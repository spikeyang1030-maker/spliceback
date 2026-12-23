# SpliceBack

**Lost the edit but still have the render and the rushes?** SpliceBack finds where each shot came from and rebuilds a video track you can trim again.

[**Try it in your browser →**](https://spikeyang1030-maker.github.io/spliceback/) · [Download the offline HTML](https://github.com/spikeyang1030-maker/spliceback/releases/latest/download/SpliceBack.html) · [中文说明](README.zh-CN.md)

[![A finished road trip video alongside its recovered source, with five shots on the timeline](docs/timeline.png)](https://spikeyang1030-maker.github.io/spliceback/)

## See what the final video left out

Open the demo in desktop Chrome or Edge. Pick **shot 02**, then **Before cut** under the right monitor. The finished video stays put. The van jumps back two seconds in the original take.

The demo matches four embedded video files locally. The [answer key](demo/manifest.json) lives outside the app. To try the entire workflow, download **Get sample media**, unzip it and export the timeline alongside those files.

## Recover your own cut

1. Choose **Open footage**. Drop in the finished video, then the original takes in any order. Use unique filenames.
2. Select **Recover timeline**. Click a shot to compare both monitors. Use Space to play and the arrow keys to step.
3. Choose **Review** to pick another take or adjust its in point. **Split here** divides a shot at the playhead. Undo keeps the last 50 changes.
4. Choose **Export timeline**. Missing and unconfirmed shots keep their exact interval of the finished video. Check every cut before finishing.

| Format | What you get |
| --- | --- |
| OpenTimelineIO | A video track with media references, source ranges and per-shot metadata |
| Final Cut Pro 7 XML | Legacy `xmeml` v5 interchange for editors that support it |
| CSV | A shot list with zero-based, end-exclusive frame ranges |

Timeline files link to local media. You may need to relink by filename. We verified both timeline formats with independent OpenTimelineIO readers. Import into Premiere Pro and DaVinci Resolve still needs hands-on testing. [Export guide](docs/export.md)

## What works

- **One video track, straight cuts, normal speed.** All files must share one constant frame rate and start at timestamp zero. Repeated shots, reordered footage and jumps inside a take are supported.
- **MP4, MOV and WebM** depend on the browser's native decoders. Try H.264 MP4 first. Up to 128 source files and 120,000 total frames including the finished video, about 83 minutes combined at 24 fps.
- **Video only.** The project does not recreate sound, effects, transitions, retiming, source timecode or layers. Identical takes, static scenes, one- or two-frame inserts, crops and heavy grading are difficult. Even high similarity can be wrong.

## How it finds the original

A shot has a simple invariant. If export frame 42 corresponds to source frame 82, frame 43 should line up with frame 83. SpliceBack searches for stretches of that relationship.

A Web Worker decodes each file with WebCodecs, builds two spatial indexes of small RGB grids, then votes for source files and frame offsets. A Viterbi pass chooses a continuous sequence of matches and gaps. A second check compares competing placements and looks for evidence of motion. Uncertain shots stay open for review.

On 16 randomized edits made from three live-action clips, the app linked 4,489 of 4,499 frames correctly and left 10 for review. On smaller, more compressed copies it left 1,409 for review. Neither run produced a wrong link. These are development fixtures, and other footage can give different results.

[Algorithm](docs/matching.md) · [Reproduce the live-action tests](docs/field.md) · [How the animation was made](demo/README.md)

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
