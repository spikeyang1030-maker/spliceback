# Recover a landscape cut from a portrait export

[Open the preview in English](https://spikeyang1030-maker.github.io/spliceback/wide/#en) · [打开中文预览版](https://spikeyang1030-maker.github.io/spliceback/wide/#zh) · [Footage credits](wide-credits.txt)

If you still have the wide takes, the missing sides of a vertical video are already on disk. The problem is figuring out **which recording, which frames, and which part of the image** went into each shot. SpliceBack uses the visible strip to identify the take and time. It then cuts the full original frames together. It cannot recover scenery from the portrait file alone.

## Try it in a minute

1. In desktop Chrome or Edge, open the preview (about 10.4 MiB, including the media). It runs the search on the device. Pick the second shot in the filmstrip. Play the two views or hide the green outline to see the full picture.
2. Click a shot in the list to compare its start and end. **Difference** compares the finished image with the estimated crop, amplified 4×. Compression, subpixel scaling and an imperfect crop can light up the difference view even at the right time.
3. Choose **Make wide MP4 → Make silent MP4**. The result should be 10 seconds, 1280 × 720, 24 fps. Or choose **Get project** there and open the unzipped `recut.mlt` in Shotcut. The demo includes its three original files. With your own material, extract the project next to your takes.
4. For your own files, use **Open footage**, choose the finished portrait edit and its original landscape recordings, and check **Recover landscape from a portrait edit**. Your files stay on your computer. **Get sample media** lets you try the same workflow using the embedded files.

The ordinary [0.5.0 release](https://github.com/spikeyang1030-maker/spliceback/releases/tag/v0.5.0) predates this mode. Use the preview above or build from the current source. **Save project** records placements, optional crop estimates and trims in version 3 JSON. Keep the original files. Reopen this JSON in a build with landscape recovery. Ordinary projects continue to use versions 1 and 2.

## What to give it

- A 9:16 export cut at normal speed from 16:9 originals. All files need the same constant frame rate, distinct filenames and a video codec supported by your browser. Start with a short H.264 MP4.
- One fixed, full-height crop per shot. Crop positions can change at each hard cut. For a 720p take the search uses a 404-pixel-wide window, rounded down to an even number. Tracking a person, zooms, dissolves, overlays and variable-speed edits are outside the tested model.
- Up to 128 sources and 120,000 decoded frames in the input set. Long recordings reduce the number of crop positions the matcher can examine. Repeated or nearly still footage, fast pans and heavy compression can leave gaps or produce incorrect placements. Always review the links. The green outline is an estimate and never crops the output.

A shot can remain unresolved. You can assign a source and in point yourself or retain the finished shot on the review timeline. A retained portrait shot has no recoverable sides. A complete wide cut needs **every** shot linked to takes of one pixel size. A [rough cut](#missing-a-take-export-a-wide-rough-cut) can keep the remaining shots vertical.

- **Export timeline** on the review page keeps the recovered timing. Choose MLT or XML and explicitly select **Make a 16:9 project at original size**. The default sequence size is the portrait export's size. The green crop is not an effect in the exported timeline. OTIO and CSV report the links. Unresolved ranges still refer to the finished file.
- **Make wide MP4** or **Trim shots** opens the recut page. Its MP4 and Shotcut ZIP include the new trims. Mixed-size takes disable MP4 and the ZIP warns that the project stays in 9:16. MP4 also needs even dimensions, at most 1920 × 1080 pixels in area, 60 fps, 7,200 frames and 120 seconds. Use the project for longer edits.
- MP4 is silent by default. The [take audio option](cut.md) needs compatible synchronized audio on every used take and an AAC encoder. The four-shot example is silent.

## Missing a take? Export a wide rough cut

[Try it in the preview](https://spikeyang1030-maker.github.io/spliceback/wide/#en) with **Try without geese.mp4**. The app runs the search again with two original takes. The geese are still in the finished edit. Only the camera file is missing.

1. Choose **Wide rough cut**. The bar shows where the picture will be wide (green) and where it will stay vertical (orange). Here 177 frames use the original wide shots and 63 use the portrait export.
2. Choose **Make silent rough cut**, then **View frame**. Playback pauses at the first vertical frame. The portrait image is centered at full height with black sides. Choose **Download rough MP4** to keep the preview.
3. Use **Review** to check an unresolved shot or **Shotcut project ZIP** to keep working elsewhere. The archive contains `rough.mlt` and `cuts.csv`. With your own footage, unzip both files beside the original takes **and** the portrait export. The demo archive includes the videos used in the exercise.
4. Close the dialog and choose **Restore all takes** to run the full demo again. For your own files, save the current project before starting a new search with additional takes.

[![Rough cut dialog with 177 wide frames and a centered 63-frame portrait interval](rough-cut.png)](https://spikeyang1030-maker.github.io/spliceback/wide/#en)

A rough cut uses the original review timing and is always silent. The MLT preserves every individual cut, labels the portrait source `[Portrait fallback]` and keeps its original frame numbers. The CSV records the status and exclusive end of each interval. The exported movie never uses an unconfirmed suggestion. Downloading it leaves the review decisions, saved trims and undo history intact.

This option appears for a **partial** edit with at least one linked shot and one unlinked or deliberately retained portrait shot. All linked takes must have the same 16:9 dimensions. Browser MP4 limits still apply. Longer cuts can use the ZIP. For a fully linked timeline, use the normal recut page to trim shots and export the complete wide cut.

## How the search works

1. [Index the finished edit](../src/core/frame-index.ts) by its small RGB grids. Searching in this direction avoids indexing every possible horizontal window of the source material.
2. [Sample every sixth frame](../src/core/crop-search.ts) of each wide take. Accumulate column sums in nine horizontal bands. A window can now be tested by subtracting sums at its edges. Look for coarse horizontal matches, then refine them near promising positions and times. Each group of eight finished frames casts at most one weighted vote for a position.
3. [Read each promising take once more](../src/read-wide.ts). Project up to 16 distinct windows per take in that pass, reducing the count to keep the stored features within the frame budget. Run the timeline matcher on these views.
4. [Check timing independently](../src/core/portrait.ts) using changes in local contrast. A pan is tricky because moving the crop sideways can resemble moving forward a frame. Check nearby offsets, motion, competing matches and agreement across the shot. Shots shorter than 16 frames cannot link automatically in this mode. Collapse duplicate placements back to real file IDs and keep weak guesses as review suggestions.

## What was measured

### Four-shot browser exercise

Three silent [CC0 recordings](wide-credits.txt) were encoded as 1280 × 720 takes. The 360 × 640 export was made by cropping each shot, scaling and re-encoding it. Here is the key, in frames starting at zero and with exclusive ends. The app gets the four video files without this list.

| Export range | Original | First source frame | Crop left in px |
| --- | --- | ---: | ---: |
| 0–55 | skyline.mp4 | 8 | 94 |
| 55–118 | geese.mp4 | 52 | 317 |
| 118–185 | station.mp4 | 9 | 584 |
| 185–240 | skyline.mp4 | 127 | 796 |

The browser recovered all four source ranges and crop positions. The automated check downloads XML, MLT, a recut ZIP, the session and the rendered MP4. It also checks the crop overlay, the difference preview, a narrow Chinese layout, reopening and a one-frame trim.

A [separate decoder](../scripts/verify_portrait.py) compared every frame with the expected original and its adjacent frames on Windows. Each output below contained 240 pictures with the expected timestamps. Every picture was closer to the intended source frame than either neighbor. The outside region covers the 876 of 1280 columns absent from the portrait edit, or 151,372,800 luma samples across the movie.

| 720p output | Whole-frame mean absolute error | Outside the crop | Worst frame outside |
| --- | ---: | ---: | ---: |
| Browser H.264 | 1.2338 | 1.2248 | 2.1823 |
| MLT rendered by melt 7.43.0 | 0.7415 | 0.7286 | 1.1321 |

These are absolute differences on an 8-bit luma scale. Re-encoding changes pixel values. This checks picture timing and content, including the missing sides. The MLT test used the command-line renderer with no portrait video in the directory. XML was parsed and checked for dimensions, file links and frame ranges. Import in a particular desktop editor still needs testing.

### Three-minute edits

Each sequence has 72 cuts at 24 fps. Independent random draws set each shot's horizontal crop. Each sequence uses the **same nine recordings** from the [long edit experiment](long-edit.md). The first was used during development. The next two crop lists were held back until the rules were fixed. The last row also uses a fresh edit order. These are controlled crops from real recordings. Unseen cameras, real social media transcodes and moving crops could perform quite differently.

| Edit seed | Crop seed | Correct frames | Wrong frames | Pending frames | Whole shots exact |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 788502 | 582311 | 3,697 | 0 | 623 | 59 / 72 |
| 703619 | 8954039 | 3,481 | 0 | 839 | 54 / 72 |
| 1504019 | 1505952 | 3,566 | 0 | 754 | 54 / 72 |

On Chrome 159.0.8154.113 the last two runs linked **7,047 of 8,640 frames** to the correct source and frame. The other 1,593 stayed unresolved. A zero in the wrong column only describes this test. The [scoring script](../scripts/measure_portrait.mjs) reads the downloaded OTIO timeline before manual review, cross-checks its links against the session and compares each placement with the withheld edit list. A whole shot also needs both boundaries exactly right. A split can place the right frames and still miss that target. Suggestions count as unresolved.

Across all three runs, 119 of 174 linked segments had the exact crop coordinate and the largest horizontal error was eight source pixels. An inaccurate overlay can coincide with correct timing. These long edits test timeline recovery and export only. They exceed the built-in MP4 duration limit.

## Reproduce

Use Node.js 24, desktop Google Chrome and a Python virtual environment. The measurements used Python 3.14.5. Run from the repository root. The first `long_edit.py` invocation downloads the nine recordings. Subsequent commands reuse those files.

```sh
npm ci --ignore-scripts
python -m pip install av==19.1.0 Pillow==13.0.0 numpy==2.5.5
python scripts/field/long_edit.py --seed 703619 --output .cache/long-confirm
python scripts/field/wide_demo.py .cache/long-confirm
node scripts/build.mjs --wide
node scripts/verify_wide.mjs
python scripts/verify_portrait.py .cache/wide-demo/takes .cache/wide-demo .cache/wide-demo/wide.mp4
```

For a quick check without downloading footage, run `npm run build` and `python scripts/field/check_portrait.py` after installing the dependencies. This uses the five-shot road trip in the repository and checks crops, frame placements and both sides of every cut in the downloaded OTIO.

To check just the public app offline, download [the preview HTML](https://spikeyang1030-maker.github.io/spliceback/wide/) and pass its path to `node scripts/verify_wide.mjs` after installing the npm dependencies. The independent movie comparison additionally needs the regenerated sources and edit manifest.

With MLT and its H.264 encoder installed, render the downloaded project beside the original takes.

```sh
cd .cache/wide-demo/takes
melt -silent recovered.mlt -consumer avformat:../shotcut.mp4 vcodec=libx264 crf=16 pix_fmt=yuv420p an=1 real_time=-1 threads=2
cd ../../..
python scripts/verify_portrait.py .cache/wide-demo/takes .cache/wide-demo .cache/wide-demo/shotcut.mp4
```

To repeat the longer runs, keep the build and downloads from above. Each directory receives a `portrait.json` report including the individual exported ranges.

```sh
python scripts/field/long_edit.py --offline --seed 788502 --output .cache/long-dev
python scripts/field/long_edit.py --offline --seed 1504019 --output .cache/long-final
python scripts/field/portrait.py .cache/long-dev --long --seed 582311 --output .cache/portrait-dev
python scripts/field/portrait.py .cache/long-confirm --long --seed 8954039 --output .cache/portrait-confirm
python scripts/field/portrait.py .cache/long-final --long --seed 1505952 --output .cache/portrait-final
node scripts/measure_portrait.mjs .cache/portrait-dev .cache/portrait-confirm .cache/portrait-final
```

### Check the rough cut

After building the four-shot demo, exercise the missing-take and retained-shot paths. These checks cover reopening a partial sample, canceling a render, seeking to the first frame of a vertical insert, inspecting the ZIP, undo and restoring the originals. The last two commands independently decode the movies and check frame timing, source content and black borders.

```sh
node scripts/verify_rough.mjs
python scripts/verify_rough.py .cache/wide-demo .cache/rough-cut/rough.mp4
python scripts/verify_rough.py .cache/wide-demo .cache/rough-cut/two.mp4 --fallback 1,2
```

The script also extracts the demonstration ZIP into `.cache/rough-cut`. To check the editable version with MLT, run the following from the repository root.

```sh
cd .cache/rough-cut
melt -silent rough.mlt -consumer avformat:shotcut.mp4 vcodec=libx264 crf=16 pix_fmt=yuv420p an=1 real_time=-1 threads=2
cd ../..
python scripts/verify_rough.py .cache/wide-demo .cache/rough-cut/shotcut.mp4
```

In the Windows test, both renderers placed the 63 portrait frames at [55, 118) and kept the three wide shots. The two-insert browser test kept [55, 185) vertical. All three 240-frame movies passed the adjacent-frame comparison. The offline road-trip check also omits one file used in two separate shots, including the very first frame. It exercises the standard upload dialog and verifies that the user ZIP contains no media.
