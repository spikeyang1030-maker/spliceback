# Find cuts in a single finished video

[Try the 10-second video](https://spikeyang1030-maker.github.io/spliceback/split/#en) · [中文示例](https://spikeyang1030-maker.github.io/spliceback/split/#zh) · [Get the sample and Shotcut timeline](https://spikeyang1030-maker.github.io/spliceback/split/SpliceBack-shots.zip) · [Use my video](https://spikeyang1030-maker.github.io/spliceback/local/#en)

[**Move the geese ahead of the skyline →**](https://spikeyang1030-maker.github.io/spliceback/split/?order=1#en) The demo detects three cuts in one file and selects the second shot. Choose **Move to start**, then **Make silent MP4**. Watch the first transition. The geese now give way to the skyline at frame 63.

[![The second shot now comes first in the browser export](order-en.jpg)](https://spikeyang1030-maker.github.io/spliceback/split/?order=1#en)

To try the same thing in Shotcut, extract the example ZIP above. Put `shots.mlt` and `MOV_0820.mp4` in the same folder. Open the project in Shotcut and move the second clip to the front. There is only one media file. Its four shots can now move independently.

[![The last Shanghai frame at 54 beside the first goose frame at 55, with three cut marks on the filmstrip](split-en.jpg)](https://spikeyang1030-maker.github.io/spliceback/split/#en)

## Try a file of your own

1. In desktop Chrome or Edge, open the [local editor](https://spikeyang1030-maker.github.io/spliceback/local/#en) and choose **Detect cuts**. You can also drop one movie onto **Open videos together**. The [offline ZIP](https://spikeyang1030-maker.github.io/spliceback/local/SpliceBack-Local.zip) needs no network or sample footage. Use a constant frame rate and start with a short H.264 MP4. The limit is 120,000 frames.
2. The left picture is the last frame before the cursor. The right picture would become the first frame of the new shot. **Next cut** or **Shift + →** goes to the next split. Press **←** or **→** to step one frame. Check both sides, then move the cut, remove it or add a missing one. Undo remembers 50 changes. The filmstrip uses sparse thumbnails.
3. Green ticks are cuts. Orange ticks are possible jumps. Visit them with **Check possible cuts**. Until you choose **Add cut**, they do not change the exported project. Check timelapses, quick pans, flashes and changes of exposure.
4. For two to 256 shots, choose **Reorder shots**. Drag a card or use **Earlier**, **Later** and **Move to start**. Cards keep their original numbers and inclusive frame labels. Very short shots may have no thumbnail. Undo remembers 50 moves. To adjust cuts again, confirm a return to the original order. Your cut corrections will stay.
5. **Make silent MP4** renders the picture in the current order. Watch and save this version before moving another shot. Moving a card discards the preview or cancels an unfinished render. The MP4 needs a browser with H.264 encoding, even dimensions up to 2,073,600 pixels in area, 1–60 fps and at most two minutes. Longer movies can still export a timeline.
6. Download the timeline and keep it beside the unchanged video. If the editor cannot resolve the relative filename, relink it to that video. A personal export contains references to the video. The demo bundles its original CC0 movie, the chosen format, a CSV and credits. The project references the original file in the new order. Save the silent preview separately. Verify your download before closing. To keep editing in SpliceBack, see the progress preview below.

Shotcut / MLT and OpenTimelineIO include a continuous A1 track when the existing [audio timing check](audio.md) accepts a single AAC-LC mix. Moving a clip on V1 leaves that track in place. XML and CSV describe picture timing. All ranges in the CSV start at zero and exclude the end frame. Each segment is marked `kept` because it uses the finished movie. In MLT the out point is inclusive.

One file cannot restore frames removed before export, reveal a crop or separate layers that have already been composited. If you find the original recordings, use [source matching](discovery.md) on them and the export. That starts a new analysis.

## Resume a single-video edit

[Open the progress preview](https://spikeyang1030-maker.github.io/spliceback/resume/?order=1#en) · [中文预览](https://spikeyang1030-maker.github.io/spliceback/resume/?order=1#zh)

The preview and current source builds support this workflow. The 0.7.0 release predates it.

1. Move the geese to the start and choose **Save progress**. Keep `SpliceBack.cuts.json`. This edit takes 258 bytes. Check that the download finished before closing the tab.
2. Open the same preview again, choose **Load progress**, and select that JSON. The geese should be selected first, followed by the skyline, railway and city lights. Choose **Make silent MP4** or keep editing.
3. For a personal movie, choose **Use my video**. To continue on another computer, transfer both the unchanged movie and the JSON. Run **Detect cuts** on the movie first, then **Load progress**. The scan recreates the pictures and suggestions. The file restores the saved cuts, frame, shot order and selected card. Save again after making changes.

The JSON holds edit decisions, dimensions, timing, file size and a sampled media fingerprint. It leaves out filenames, footage, undo history and the rendered preview. The fingerprint helps catch accidental substitutions. Files up to 192 KiB are checked in full. Larger files use 64 KiB each at the start, middle and end, so changes elsewhere can go undetected. Keep the original. A renamed copy works.

The loader checks the file format, frame ranges and shot order before replacing any edits. Progress files are limited to 1 MiB. Changing the order back to the original counts as an edit if the saved order was different. The [multi-file review](session.md) uses a separate `.spliceback.json` format. A CSV or Shotcut project cannot be loaded as progress.

The [offline test](../scripts/verify_split.mjs) saves a corrected cut and shot order, closes the page and loads the JSON into a fresh browser context. The CSV and Shotcut exports must match byte for byte. A mismatched fingerprint, a truncated file and a cancelled replacement must leave the current edit and undo history intact.

## Can we verify a longer reorder?

A [49-shot experiment with runnable scripts](https://github.com/spikeyang1030-maker/spikeyang1030-maker/tree/0daca84dd3d845bf2e72bbef661dc5436283fb23/notes/shot-order) moves two shots to the start of a 116.75-second movie. After H.264 compression, a sparse grayscale comparison ranked a different frame first 140 times. On the test machine we also compared the raw input to the video encoder against the independently decoded source. All 2,802 picture hashes and timestamps matched the expected order in Chrome and Edge. The compressed video packets were the same with and without the observer in each browser. This checks one specific edit. Hardware encoding and pixel formats can differ on other systems.

## How a cut is chosen

The demo embeds the finished movie alone. A [worker](../src/worker.ts) decodes it in presentation order with the same timing checks as source matching. The [detector](../src/core/scenes.ts) compares 16 × 9 RGB grids of consecutive frames.

- A candidate needs a mean change of at least nine levels per channel, at least 1.8 times the change immediately before and after it. The first and last frame cannot become automatic one-frame shots.
- A strong change also clears 12 levels plus twice the median of the surrounding changes, looking up to five steps to either side. We skip jumps that closely return to the previous picture within two frames.
- For a weaker change, compare the ranges of each colour channel over the three frames before and three frames after. A persistent shift across at least half the grid, with at least one eighth changing more than the variation within the windows, earns a review marker. It never splits a clip by itself.

This is a hard-cut detector. It can miss low-contrast or very short edits. A sudden lighting change can look like a cut. Dissolves have no single correct hard boundary. You can always place a split yourself, including between visually identical frames.

## Measurements

These are controlled fixtures, not a general accuracy estimate. Both three-minute edits use the [same nine recordings](long-edit.md) in different orders at 24 fps. All adjacent shots in those two edits use different takes. Seed 703619 was available during development. We generated 431652 after choosing the rules. Only the selected movie entered the browser's scan. The comparison script retained the edit list outside the page.

| Input | Known cuts | Exact automatic cuts | Extra automatic cuts | Review markers |
| --- | ---: | ---: | ---: | ---: |
| 703619 at 720p | 71 | 71 | 0 | 0 |
| 703619 at 360p | 71 | 71 | 0 | 3 |
| 431652 at 720p | 71 | 71 | 0 | 0 |
| 431652 at 360p | 71 | 71 | 0 | 3 |
| Nine takes scanned separately | 0 | 0 | 0 | 0 |
| Three same-camera jump tests | 9 | 4 | 0 | 6 |
| A 16-frame dissolve and two brief flashes | 0 | 0 | 0 | 0 |

In the same-camera tests, the station yielded one automatic cut and two genuine suggestions. All three goose cuts were automatic. The skyline yielded only suggestions, three real jumps and one false alarm. The low-resolution three-minute runs each had three unnecessary suggestions. These figures are from offline Chrome 159 on Windows.

## Reproduce

The short example uses [three recordings distributed in the repository](wide-credits.txt) to prepare one silent MP4. With Node 24, desktop Chrome and an active Python environment, run these commands from the repository root.

```sh
npm ci --ignore-scripts
python -m pip install av==19.1.0 Pillow==13.0.0 numpy==2.5.5
python scripts/field/wide_demo.py
python scripts/field/find_demo.py
python scripts/field/split_checks.py
npm run build -- --local-only --find
node scripts/verify_split.mjs --jumps
node scripts/field/check_split.mjs
```

Open `dist/SpliceBack-Split.html` offline. The demo has 240 frames with cuts at 55, 118 and 185. The [browser tests](../scripts/verify_split.mjs) also import a renamed copy into the empty editor and check an edited CSV. To measure the longer edits, generate the fixtures using [the long-edit procedure](long-edit.md). The first run downloads public recordings if needed.

```sh
python scripts/field/long_edit.py --seed 703619 --output .cache/long-confirm
python scripts/field/long_edit.py --offline --seed 431652 --output .cache/solo-independent
node scripts/field/check_split.mjs .cache/long-confirm .cache/solo-independent
```

For an independent render check, install the MLT renderer with FFV1 and PCM support. Run these additional steps after preparing the short example.

```sh
python -m pip install imageio-ffmpeg==0.8.2
python scripts/verify_mix.py make .cache/mix
node scripts/verify_split.mjs --mix --jumps
python scripts/verify_split_export.py --melt melt
```

The [render test](../scripts/verify_split_export.py) exercises the silent demo, a 24 fps stereo fixture and a 30000/1001 fps mono fixture. For each movie it checks the browser's silent MP4 with the second shot moved to the front. MLT renders the browser project in its original order, an independent edit moving the last shot to the front and the browser's reordered project. Each of the 2,880 output frames must have the expected unique closest grayscale picture among all 240 movie frames. The two audio fixtures also check the decoded signal in a window per video frame. This exercises the Shotcut rendering engine. Other NLE imports may still need relinking.
