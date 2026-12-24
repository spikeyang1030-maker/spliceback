# Recover a landscape cut from a portrait export

[Open the preview in English](https://spikeyang1030-maker.github.io/spliceback/wide/#en) · [打开中文预览版](https://spikeyang1030-maker.github.io/spliceback/wide/#zh) · [Footage credits](wide-credits.txt)

If you still have the wide takes, the missing sides of a vertical video are already on disk. The problem is figuring out **which recording, which frames, and which part of the image** went into each shot. SpliceBack uses the visible strip to identify the take and time. It then cuts the full original frames together. It cannot recover scenery from the portrait file alone.

## Swipe between the two edits

[Open the 10-second comparison](https://spikeyang1030-maker.github.io/spliceback/reveal/#en) on a phone or computer. The sample starts paused at frame 55. Drag the green slider, or tap the **9:16** and **16:9** endpoints. Both views use the same instant. Try the first and last skyline shots to see how far the crop moved. The white slider scrubs time. The four thumbnails jump to the cut points.

The comparison plays a pre-rendered example. To run recovery, [try the missing shot](https://spikeyang1030-maker.github.io/spliceback/wide/?find=geese#en) in desktop Chrome or Edge. After the page has loaded you can disconnect, inspect the proposal, link the recording and export a new movie.

**Copy frame link** shares the displayed frame, slider value and language. If clipboard access fails, copy the URL from the text box. For example, compare [the last station frame](https://spikeyang1030-maker.github.io/spliceback/reveal/?f=184&wide=0#en) with [the start of the skyline shot](https://spikeyang1030-maker.github.io/spliceback/reveal/?f=185&wide=100#en). The page only shows the built-in public sample.

### Look before or after a cut

Select a shot and choose **See what was cut**. Only then does the viewer fetch that shot’s original take (1.1–3.6 MiB). The green interval marks the frames used in this occurrence. The first and last shots use different portions of the same skyline recording. Pause inside the interval to jump to the corresponding frame in the edit. Pause outside it to add the frames through the one on screen.

[Open geese.mp4 at frame 4](https://spikeyang1030-maker.github.io/spliceback/reveal/?f=55&source=4#en). **Copy source link** includes the shot’s start frame in the edit, the selected source frame and the language. Frames are numbered from zero. This shot originally uses 52 through 114 inclusive. **Add 48 frames at the start** opens [the editor](https://spikeyang1030-maker.github.io/spliceback/wide/?extend=55-4#en). It runs recovery from the supplied videos and applies the extension only if the fixed sample matches. The other end works too. [Choosing frame 162](https://spikeyang1030-maker.github.io/spliceback/wide/?extend=55-162#en) makes the new exclusive out point 163. Either edit lasts 12 seconds. Export an MP4 or a project, or reset the shot to undo the change. These links have no effect on imported footage or saved sessions.

[Download the timeline](https://spikeyang1030-maker.github.io/spliceback/reveal/SpliceBack-timeline.zip) for the unmodified ten-second example. Unzip the folder. Both Shotcut projects use the same four cuts and reference only the three landscape recordings. The saved SpliceBack review also needs `offset.mp4`. The separate [moving crop example](https://spikeyang1030-maker.github.io/spliceback/wide/SpliceBack-portrait.zip) pans during each shot.

### One decoder, two views

The [small player](reveal/) decodes a silent 842 × 360 H.264 video. Each frame contains a 640 × 360 copy of the recovered movie and a 202 × 360 copy of the vertical export. This keeps the two pictures together during playback and seeking. The page places the vertical picture at the crop position from the recovered timeline. As you move the slider, the sides brighten. At **16:9**, the entire picture comes from the recovered movie.

The [media preparation script](../scripts/field/reveal.py) checks timestamps and compares both halves against the corresponding input frames and their neighbors. The [browser check](../scripts/verify_reveal.mjs) uses a second decoder as a reference at the first and last frame of each shot. It checks the canvas pixels and crop outline at both slider endpoints, in English and Chinese, at 320, 390 and 1280 CSS pixels. It also exercises touch, keyboard controls, replay, a failed video request and servers without byte ranges. Chrome's mobile emulation covers screen dimensions and touch input. Physical phones and mobile Safari still need testing.

## Make your own interactive comparison

Use the [current editor](https://spikeyang1030-maker.github.io/spliceback/local/?portrait=1#en) or build from source. The 0.6.0 release predates this preview.

1. Open a vertical edit and its original recordings. Recover the timeline. For a moving crop, review the proposed ranges and link the ones you have checked.
2. In **Review timeline**, select a linked shot with a visible crop and choose **Export comparison**. It starts with just that shot. Check the first and last frame numbers. You can select **Entire edit** when every shot has a confirmed link and a crop.
3. Choose **Build local preview**. Drag across the picture, step through frames and check the full **16:9** view. **Download interactive HTML** saves a single file. Open it directly in Chrome or Edge. No server or upload is required.

**Check what you are sharing.** A recipient can extract both views, including anything hidden by a crop, blur or overlay in the portrait edit. The file embeds the selected interval as a new silent video. It includes the frame rate, crop positions, relative cut points and initial language. Source filenames, project JSON and audio stay out of the player. Images can still identify people and places.

The export uses the original review timing. Trimming in the other pane does not change this interval. Select up to 30 seconds at up to 60 fps. Use a finished edit no larger than 1080p by area and 16:9 takes up to 1080p or at 3840 × 2160. Use a full-height 9:16 crop of a 16:9 original, supported SDR colour and a browser with H.264 encoding. The output pairs both views at 360 pixels high in one video track. The vertical view comes from the actual finished edit. Each crop position is rounded to the nearest pixel at preview size.

To reproduce the [moving example](https://spikeyang1030-maker.github.io/spliceback/compare/#en), first build the Wide edition with the moving fixture as described below. Run these checks in the project root.

```sh
node scripts/verify_comparison.mjs
python scripts/verify_comparison.py .cache/wide-demo .cache/comparison/shot.html --shot 1
python scripts/verify_comparison.py .cache/wide-demo .cache/comparison/edit.html
node scripts/comparison_page.mjs
node scripts/verify_comparison_page.mjs
```

The browser downloads the second shot and the entire edit, checks cancellation, then reopens both files offline. The decoder checks all 63 and 240 frames against both source videos and their neighbors, along with the timing table and the single silent video track. For each shot it compares the portrait view to a fresh crop of the original as a negative control. This test uses one controlled edit.

The last two commands build the [public example](https://spikeyang1030-maker.github.io/spliceback/compare/#en) in `dist/compare/` and test it on a loopback server. The web page opens on the second shot at frame 55. Its download is the [standalone file](https://spikeyang1030-maker.github.io/spliceback/compare/SpliceBack-comparison.html), unchanged from the editor. It starts on frame zero and includes no links to this site. Only use a trusted, reviewed demo export for the public page. The editor has no publish step.

## Try it in a minute

1. In desktop Chrome or Edge, open the preview (about 11.9 MiB, including the media). It runs the search on the device. Pick the second shot in the filmstrip. Play the two views or hide the green outline to see the full picture.
2. Click a shot in the list to compare its start and end. **Difference** compares the finished image with the estimated crop, amplified 4×. Compression, subpixel scaling and an imperfect crop can light up the difference view even at the right time.
3. Choose **Make wide MP4 → Make silent MP4**. The result should be 10 seconds, 1280 × 720, 24 fps. Or choose **Get project** there and open the unzipped `recut.mlt` in Shotcut. The demo includes its three original files. With your own material, extract the project next to your takes.
4. [Open your portrait footage](https://spikeyang1030-maker.github.io/spliceback/local/?portrait=1#en) and choose the finished edit and its original landscape recordings. **Recover landscape from a portrait edit** is already checked. Your files stay on your computer. In the demo, **Get sample media** lets you try the same workflow with the embedded files.

For the current offline editor, [download the ZIP](https://spikeyang1030-maker.github.io/spliceback/local/SpliceBack-Local.zip), extract it and open `SpliceBack-Local.html`. Check **Recover landscape from a portrait edit** for a new landscape recovery. Keep your videos when saving a project. This build includes no samples.

The [first landscape preview](https://github.com/spikeyang1030-maker/spliceback/releases/tag/landscape-preview-1) includes an example but predates motion search without timing hints, editable portrait filters and phone rotation support. The [0.5.0 release](https://github.com/spikeyang1030-maker/spliceback/releases/tag/v0.5.0) predates landscape recovery. **Save project** uses version 4 when a link or an alternative includes a moving crop path. Reopen it with SpliceBack 0.6.0 or later. Other landscape projects use version 3. Ordinary projects still use versions 1 and 2. Keep the original media files with your project.

## Follow a moving crop

[Open the moving example](https://spikeyang1030-maker.github.io/spliceback/wide/?track=1#en) in desktop Chrome or Edge. It uses the same three recordings as the fixed example. This time the vertical window moves during each shot. Watch the second shot as the window travels 240 pixels from left to right.

1. Pick a row to inspect it. Drag the slider or use **First frame** and **Last frame**. The green box should follow the vertical picture, including near the cuts. The graph shows how the left edge moves over time. Read the pixel position beside it.
2. Check only the ranges you want. Nothing is selected for you. **Link selected** turns each checked interval into one shot, replacing any internal cuts and hints. Choose **Keep existing cuts and hints** to preserve them, including manual splits. The recording and timing of existing links stay in place. **Undo** reverses the batch.
3. With all four shots linked, use **Make wide MP4** to render the original field of view. The crop path guides review and difference checks. The wide MP4 always shows the full frame. Changing a linked in point removes its old path from the new placement.

**Already linked, but the green box drifts?** On your own files, choose **Recheck framing** when every shot is linked. If there are also gaps, use **Track moving crops**. Rows marked **Framing only** change the green box. The original file, in point, cut boundaries and alternative matches stay in place. Scrub before accepting. You can choose just one row or leave them all unchecked.

For these rows the tracker must confirm the same recording and frame on every frame of an existing automatic link. The shot must span at least 16 frames and the new left edge must move by at least four source pixels without a sudden jump. Manual links, shots kept from the finished edit and existing paths are skipped. The crop path affects review and the difference view. The landscape export still uses the full recording.

For your own recordings, run the ordinary portrait search first. When unresolved ranges remain, choose **Track moving crops**. If the sizes, duration or frame rate prevent tracking, the editor explains what to change.

| Input for moving crops | Requirements |
| --- | --- |
| Finished edit | 360 × 640, 720 × 1280 or 1080 × 1920, up to 30 seconds |
| Original takes | One size throughout, 1280 × 720, 1920 × 1080 or 3840 × 2160 |
| Timing | One constant rate across every file, 23.976 (24000/1001), 24, 25, 29.97 (30000/1001) or 30 fps |
| Media | MP4, decoded as 8-bit I420 or NV12, square pixels, no mirroring |

Keep the exact time base when exporting from a camera or editor. A 29.97 fps recording and a 30 fps export have different frame grids. At 30000/1001 fps, 899 frames fit in 30 seconds and 900 run slightly over. At 24000/1001 fps, the limit is 719 frames.

**Shot on a phone?** Use the dimensions you see during playback. For example, a file stored as 640 × 360 with a 90° display rotation counts as 360 × 640. The edit and the takes may have different 0°, 90°, 180° or 270° display rotations. The tracker reads the original brightness plane in display order. The green box and saved crop positions use the displayed left edge. The files still need a constant frame rate.

**What if the first pass found no useful timecodes?** [The tracker](../src/core/motion-search.ts) can start with 16 frames of hints for one recording and time offset. It can also [search the pictures directly](../src/core/motion-probes.ts). It compares every fourth frame of the edit with every source frame, allowing the crop to move. Two overlapping windows of six samples must agree on the same unique recording and offset. This second route needs at least 25 frames of evidence, up to 28 depending on alignment.

Before proposing a range, the tracker rechecks the crop at every possible integer column and compares adjacent source times with their own crop positions. A jump larger than one eighth of the crop width triggers separate checks on either side. A second pass looks for competing explanations, including translated copies in other recordings or elsewhere in the same take. It screens candidates using sparse samples, so it can miss a rival. Short shots, repeated patterns, skipped frames and camera pans remain difficult. Check the green box at both cuts before linking.

The tracker keeps up to 48 MiB of brightness samples across the edit and **all** takes. Each [profile](../src/core/motion-grid.ts) keeps every source column. The last column below assumes a 30-second edit at 30 fps. Shorter edits leave more room for the originals. Decoded pictures, the editor and temporary search tables need additional memory.

| Take | Vertical samples | Crop width | Left edge in source pixels | Total source frames at that limit |
| --- | --- | ---: | ---: | ---: |
| 1280 × 720 | 18 full bands | 404 | 0–876 | 1,900 |
| 1920 × 1080 | Middle third of 12 bands | 606 | 0–1,314 | 1,900 |
| 3840 × 2160 | Middle fifth of 10 bands | 1,214 | 0–2,626 | 1,026 |

The demo uses [four controlled moving crops](../scripts/field/wide_demo.py) on real footage. On our desktop Chrome run, the fixed search left all 240 frames unresolved. After checking and linking the four proposed ranges, the saved project matched every source frame and every integer crop position. An [independent decode](../scripts/verify_portrait.py) of the full-width MP4 found every picture closer to its expected source frame than to either neighbor. These measurements describe this ten-second example only.

## Work with 4K originals

Open the [current preview](https://spikeyang1030-maker.github.io/spliceback/local/?portrait=1#en) in desktop Chrome or Edge. Choose the finished portrait edit and your **3840 × 2160** landscape recordings. Start with a short, constant-rate SDR clip. Use **Track moving crops** after the fixed search. Scrub the proposed cuts, then link the ones you trust.

- **Make wide MP4** keeps the full 3840 × 2160 picture when all shots are linked. The browser re-encodes it in H.264. Keep the cut within 30 seconds and 30 fps. If the browser cannot encode UHD or the cut is longer, choose the original-size Shotcut project. A partial rough cut with portrait inserts still has a 1080p MP4 limit.
- **Reframe** crops directly from the original and exports at the portrait edit size, up to 1080 × 1920. **Export comparison** makes an interactive 842 × 360 preview. Neither changes your reviewed path.

The UHD test in [check_motion.py](../scripts/field/check_motion.py) enlarges two bundled recordings before cutting 96 frames at 30 fps. One crop starts at the far left and the other at the far right. The test reopens the review and checks the full-width movie, both sides of the comparison and a new portrait crop outside the first framing. This controlled example tests coordinates and timing. Stabilisation, zoom and HDR are outside this test.

A [second test](../scripts/field/measure_uhd.py) tiles four 1920 × 1080 recordings into each of two 3840 × 2160 files. It preserves each column without enlarging the pictures. The first crop crosses the vertical seam. The second starts at the rightmost possible column. After linking both suggestions in desktop Chrome 159, all 96 source frames and left edges matched the programmed edit. The largest per-frame mean absolute luma error in the wide MP4 was 2.35 out of 255 on an eight-pixel sampling grid. These are controlled composites. Test your camera files before relying on the result.

## Can two recordings explain the same view?

A second copy of a take can start later or place the visible strip a few pixels to one side. In a [35-frame test](../tests/motion-search.test.ts), a copy shifted by two pixels fell between the positions used for coarse search. The tracker used to suggest the first take even though both contained the whole crop.

The final check compares the selected strip with other possible in-points, including repeats in the same recording. It checks horizontal positions one pixel apart. If a competing path matches every tested brightness sample within one level for the whole run, the tracker withholds the suggestion. The check also leaves a range unresolved if it runs out of work budget on repetitive footage.

These comparisons use vertically averaged rows and omit four columns at each crop edge. They cannot establish authorship or rule out every re-encoded copy. Inspect the sources when multiple versions of a shot are available.

## Reframe a shot in the browser

[**Try the other goose**](https://spikeyang1030-maker.github.io/spliceback/wide/?reframe=1#en) in desktop Chrome or Edge. The browser first finds the four shots of the fixed-crop sample. It opens shot 02 on frame 55. Click **Try the other goose** and scrub to frame 117. The dashed rectangle stays where the original edit was. The green rectangle and the portrait preview follow the new framing. This shortcut places two example keys at 720 and 680 source pixels. It only appears for the bundled geese shot.

[![The recovered shot, two position keys and the new portrait crop at frame 86](reframe-en.png)](https://spikeyang1030-maker.github.io/spliceback/wide/?reframe=1#en)

1. With [your own footage](https://spikeyang1030-maker.github.io/spliceback/local/?portrait=1#en), recover a portrait edit and check its links. Choose a linked shot with a known crop in **Review timeline**, then **Reframe**.
2. Click inside the wide image to centre the crop on a subject. Alternatively, set **Left edge** in original source pixels. One position key holds the crop still. Move to another frame and click again to pan. **Set key** pins the position you see. **Remove key** and **Reset shot** let you go back.
3. Choose **This shot** or **Entire edit**, then **Build silent portrait MP4**. Inspect the rendered movie before downloading. When every shot is available within the limit, the shot menu lets you adjust several shots for the same export. An untouched shot retains its original recovered crop.
4. For an editable version choose **Entire edit** and download the Shotcut project. Place the MLT file next to the original takes. The sample ZIP already contains its three recordings. The [Shotcut filter](#edit-the-portrait-framing-in-shotcut) needs the affine plugin. The project uses a simplified curve and can differ slightly from the MP4.

**Export before closing.** New positions exist only while this dialog is open. Closing it leaves the saved review, the original crop, the comparison and any separate trim session unchanged. Between keys the camera moves linearly, rounded to the nearest source pixel. It holds still outside the keyed interval. Motion stops at each cut.

The export uses the review timing and the original takes. It can expose details hidden by the original framing, blur, titles or captions. Inspect the new view before sharing it. The result has no audio, subtitles or effects from the reference. It requires linked 16:9 sources, a full-height 9:16 crop, supported SDR colour, takes up to 1080p or at 3840 × 2160, an even portrait output size up to 1080p by area, and at most 30 seconds at up to 60 fps per export. [Moving-crop recovery](#follow-a-moving-crop) has narrower input limits.

### Check the exported pixels

After building the Wide edition, run these tests. They use a different pair of keys on the moving sample to test a pan to the right.

```sh
node scripts/verify_reframe.mjs
python scripts/verify_reframe.py .cache/wide-demo .cache/reframe/shot.mp4 --shot
python scripts/verify_reframe.py .cache/wide-demo .cache/reframe/whole.mp4
```

On our Windows Chrome and Edge runs, the 63-frame shot and all 240 frames of the full edit were closer in luma to the expected crop than to a one-pixel shift or the preceding or following source frame. For the second shot, each frame was closer to the new crop than to the old portrait picture. The other three shots kept their recovered paths. This is a controlled test on one short edit.

## Edit the portrait framing in Shotcut

[Download a ten-second project](https://spikeyang1030-maker.github.io/spliceback/wide/SpliceBack-portrait.zip) (6.1 MiB). Extract the entire folder and open `portrait.mlt`. Click the **V1 track header** to the left of the clips, then open **Filters → Size, Position & Rotate** and the **Keyframes** panel. Scrub through the geese in shot 02. Save a copy to experiment with the framing. All four shots play from the three original wide recordings. The vertical reference movie is absent.

To reproduce it in the [browser](https://spikeyang1030-maker.github.io/spliceback/wide/?track=1#en), review and link the four moving shots. Choose **Export timeline → Shotcut · Editable portrait framing** and then **Project + media ZIP**. With your own videos, use **Download file** and save the MLT next to the recordings, or supply their folder in the export dialog.

A single track filter holds the pan on the project timeline. Each shot has its own start and end positions, even when two clips play the same part of one file. At a cut, the last frame of one shot and the first frame of the next have separate keys. This prevents the filter from panning across a cut. Splitting a clip leaves the positions in place. **If you move or shorten shots, adjust the track keyframes to match the new timing.**

A fixed shot holds one rectangle throughout its duration. Shots without a measured position use the corresponding interval from the finished edit. Check the frame count in the dialog and keep that file available for any fallback picture or optional A1 mix. The project uses the portrait edit's resolution and the cuts on the review page. Use an even width. A 405 × 720 project rendered with skewed rows in MLT 7.43.0, so this export is disabled for odd widths.

The [keyframe selector](../src/core/portrait-mlt.ts) connects measured positions with straight lines. For a moving shot up to 900 frames, it finds the fewest measured points that preserve both ends and stay within one source pixel of the tracked path at every frame. This bound applies to the simplification step. Tracking, scaling and the editor's own rounding can introduce additional error. The [MLT affine filter](https://www.mltframework.org/plugins/TransitionAffine/) uses timeline frames on V1. A clip-level filter could restart a pan when the clip was split before the filter panel had been opened.

In the sample, 240 positions became 38 keys. With Windows MLT 7.43.0 and its affine filter, all 240 rendered frames were closest to the corresponding time in the independently encoded vertical reference on a five-pixel sampling grid. Mean absolute luma error over the entire picture was 2.2865 out of 255, with a worst frame of 3.7895. [Reproduce the render](#check-the-portrait-project) to test your installation.

## A harder 1080p test

We cropped five shots from three 1920 × 1080 recordings, following three linear paths and two eased paths. Both the ten-second portrait export and the takes were encoded at 30 fps. Each test began with the finished video and the available takes, then accepted every suggested range for measurement.

All 300 frames initially needed review. The [earlier tracker](https://github.com/spikeyang1030-maker/spliceback/blob/d7f2b69e7030aac554a91db98af9504c99cc2772/docs/landscape.md#a-harder-1080p-test) recovered 192 frames with all three takes available. Both forest shots lacked a timing hint with enough support. The current tracker recovered all five shots on the same MP4 files in desktop Chrome 159.

| Recordings supplied | Correct file and frame | Wrong link | Missing and left open | Ambiguous and left open |
| --- | ---: | ---: | ---: | ---: |
| Forest, ocean and takeoff | 300 | 0 | 0 | 0 |
| Ocean removed | 231 | 0 | 69 | 0 |
| All three plus a shifted forest copy | 192 | 0 | 0 | 108 |

For the last run we cropped 128 columns from the left of the forest recording, padded the right edge and encoded that copy separately. Both versions contain the entire view used in the two forest shots. The tracker left both shots open. The measured left edge matched the expected integer column on every linked frame across these three runs. These are controlled edits of real footage. Re-encoding or using a different camera can change the result.

## What to give it

- A 9:16 export cut at normal speed from 16:9 originals. All files need the same constant frame rate, distinct filenames and a video codec supported by your browser. Start with a short H.264 MP4.
- The first pass assumes a fixed, full-height crop per shot. Crop positions can change at each hard cut. For a 720p take the search uses a 404-pixel-wide window, rounded down to an even number. A [second pass](#follow-a-moving-crop) handles some horizontal movement. Zooms, dissolves, overlays and speed changes remain outside the tested model.
- Up to 128 sources and 120,000 decoded frames in the input set. Long recordings reduce the number of crop positions the matcher can examine. Repeated or nearly still footage, fast pans and heavy compression can leave gaps or produce incorrect placements. Always review the links. The green outline is an estimate. Check it before using the editable portrait export.

A shot can remain unresolved. You can assign a source and in point yourself or retain the finished shot on the review timeline. A retained portrait shot has no recoverable sides. A complete wide cut needs **every** shot linked to takes of one pixel size. A [rough cut](#missing-a-take-export-a-wide-rough-cut) can keep the remaining shots vertical.

- **Export timeline** on the review page keeps the recovered timing. Choose MLT or XML and explicitly select **Make a 16:9 project at original size**. The default sequence size is the portrait export's size. Ordinary MLT and XML omit framing filters. OTIO and CSV report the links. Unresolved ranges still refer to the finished file.
- **Make wide MP4** or **Trim shots** opens the recut page. Its MP4 and Shotcut ZIP include the new trims. Mixed-size takes disable MP4 and the ZIP warns that the project stays in 9:16. At [3840 × 2160](#work-with-4k-originals), the MP4 limit is 30 seconds at up to 30 fps. For other sizes, MP4 needs even dimensions, at most 1920 × 1080 pixels in area, 60 fps, 7,200 frames and 120 seconds. Use the project for longer edits.
- MP4 is silent by default. The [take audio option](cut.md) needs compatible synchronized audio on every used take and an AAC encoder. The four-shot example is silent.

## Missing a take? Export a wide rough cut

[Try it in the Wide demo](https://spikeyang1030-maker.github.io/spliceback/wide/#en) with **Try without geese.mp4**. The app runs the search again with two original takes. The geese are still in the finished edit. Only the camera file is missing.

1. Choose **Wide rough cut**. The bar shows where the picture will be wide (green) and where it will stay vertical (orange). Here 177 frames use the original wide shots and 63 use the portrait export.
2. Choose **Make silent rough cut**, then **View frame**. Playback pauses at the first vertical frame. The portrait image is centered at full height with black sides. Choose **Download rough MP4** to keep the preview.
3. Use **Review** to check an unresolved shot or **Shotcut project ZIP** to keep working elsewhere. The archive contains `rough.mlt` and `cuts.csv`. With your own footage, unzip both files beside the original takes **and** the portrait export. The demo archive includes the videos used in the exercise.
4. Close the dialog. Choose **Find the missing take** to fill just the gap, or **Reset sample** to start the full demo over.

[![Rough cut dialog with 177 wide frames and a centered 63-frame portrait interval](rough-cut.png)](https://spikeyang1030-maker.github.io/spliceback/wide/#en)

A rough cut uses the original review timing and is always silent. The MLT preserves every individual cut, labels the portrait source `[Portrait fallback]` and keeps its original frame numbers. The CSV records the status and exclusive end of each interval. The exported movie never uses an unconfirmed suggestion. Downloading it leaves the review decisions, saved trims and undo history intact.

This option appears for a **partial** edit with at least one linked shot and one unlinked or deliberately retained portrait shot. All linked takes must have the same 16:9 dimensions. Browser MP4 limits still apply. Longer cuts can use the ZIP. For a fully linked timeline, use the normal recut page to trim shots and export the complete wide cut.

## Found another recording?

[Open the missing shot directly](https://spikeyang1030-maker.github.io/spliceback/wide/?find=geese#en). The browser recovers a partial edit first, then searches the withheld recording. Drag the slider. The original shows a second adult goose outside the green box. Tick **geese.mp4** and choose **Link selected**. Shot 02 now uses 63 frames of wide footage, starting at source frame 52. **Undo** returns to the partial edit.

[![The finished frame beside the proposed original with a green crop outline and 63 frames selected](add-takes.png)](https://spikeyang1030-maker.github.io/spliceback/wide/?find=geese#en)

For your own portrait edit, choose **Add missing takes** above the monitors. You can also reopen a previously saved partial project first. Select new 16:9 recordings with distinct names at the same frame rate, or choose one recording already in the project to look for another use of it. Check both ends of each proposed range. The search compares only the selected files with the finished edit. A lookalike can win if the real take is absent.

- Only checked ranges of missing or unresolved shots change. No boxes start checked. A proposal stops at each existing cut, even a manual split. Existing links, shots kept from the export and trims on unchanged placements survive.
- Accepted ranges may split an unresolved interval. The remaining parts keep their earlier suggestions with the in points advanced by the split. You can undo the whole batch in one step.
- Only newly used files join the project. Keep those files when you save and reopen. For a second search of a file already added, use the dropdown. A new file with a duplicate name is rejected. The 128-take and 120,000-frame limits apply to the old project plus the entire proposed batch.
- The demo uses its embedded recordings. Use **Open footage** for personal files.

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

### Recovery in two batches

We divided the nine recordings by alternating entries in each fixture's source list. Chrome searched one group first and then the other. The test checked **every** proposed range so a bad suggestion would count as a wrong link. The numbers come from the exported OTIO and saved project. After each run, undo had to reproduce the first timeline and its source list exactly.

| Edit / crop seeds | Files at first → added | Initially correct | Offers | Additional correct frames | Final correct | Wrong | Unresolved | Exported segments |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1504019 / 1505952 | 5 → 4 | 1,895 | 25 | 1,686 | 3,581 | 0 | 739 | 76 |
| 1504019 / 1505952 | 4 → 5 | 1,686 | 31 | 1,895 | 3,581 | 0 | 739 | 75 |
| 2440867 / 2442511 | 5 → 4 | 2,182 | 24 | 1,532 | 3,714 | 0 | 606 | 75 |
| 2440867 / 2442511 | 4 → 5 | 1,532 | 34 | 2,182 | 3,714 | 0 | 606 | 80 |

Both orders gave the same frame counts for each edit on Chrome 159.0.8154.113. Keeping old cuts gave different segment counts. The first edit was used during development. The second used a new cut order and crop seed on the same nine recordings. Each edit has 72 shots and 4,320 frames. These four runs cover two edits. They cannot establish accuracy for independent footage or show that smaller searches are generally better.

## Reproduce

Use Node.js 24, desktop Google Chrome and a Python virtual environment. The measurements used Python 3.14.5. Run from the repository root. The four-shot exercise uses the three CC0 excerpts in the repository. After installing dependencies, this sequence runs offline. The last command uses MLT with the affine filter to render both Shotcut projects. Omit `--melt melt` to check just the two extended MP4s.

```sh
npm ci --ignore-scripts
python -m pip install av==19.1.0 Pillow==13.0.0 numpy==2.5.5
python scripts/field/wide_demo.py
node scripts/build.mjs --wide
node scripts/verify_wide.mjs --pack
node scripts/verify_extension.mjs
python scripts/field/check_extension.py --melt melt
node scripts/verify_tracking.mjs
python scripts/verify_portrait.py .cache/wide-demo/takes .cache/wide-demo/moving .cache/track-check/recovered.mp4
python scripts/verify_portrait.py .cache/wide-demo/takes .cache/wide-demo .cache/wide-demo/wide.mp4
```

The archive is written to `.cache/wide-demo/SpliceBack-timeline.zip`. The [browser test](../scripts/verify_extension.mjs) relinks the archived media in a fresh Local editor, renders both changes and checks reopening and reset. The [pixel test](../scripts/field/check_extension.py) checks the timing and luma of all 576 frames against the three recordings. At both ends of the extended shot, it also checks the adjacent frames to detect off-by-one errors.

To prepare fresh derivatives from the nine full recordings, run `python scripts/field/long_edit.py --seed 703619 --output .cache/long-confirm` (downloads on first use), then `python scripts/field/wide_demo.py .cache/long-confirm`. The optional `--pack` flag checks byte identity against the bundled takes, which a different encoder build may not reproduce.

For a quick check without downloading footage, run `npm run build` and `python scripts/field/check_portrait.py` after installing the dependencies. This uses the five-shot road trip in the repository and checks crops, frame placements and both sides of every cut in the downloaded OTIO.

For the moving case, run `python scripts/field/check_motion.py` after the same build. This turns the bundled road-trip clips into two 48-frame shots moving in opposite directions. The 24 fps case uses a 360 × 640 edit. For the 30 fps cases the test enlarges and retimes consecutive source frames, then makes 720 × 1280 and 1080 × 1920 edits. The browser gets only the videos. The test checks the source, in point, left edge within two pixels, unchecked initial state, undo and reopening with the files supplied in a different order. A second 24 fps run stores the edit and one take sideways with opposite display rotations. For this run and the largest edit, the test decodes every frame of the full-width MP4 and compares a grid of brightness values with the upright originals. This also tests the cut from a rotated take to an upright one.

For the [4K composite](#work-with-4k-originals), run `python scripts/field/measure_uhd.py` after caching the recordings with `long_edit.py`. The script checks local copies of the forest, ocean, skyline and takeoff footage, uses consecutive frames at 30 fps and places its results under `.cache/uhd-*`. Compare the programmed crops in `cuts.json` with the saved `moving.spliceback.json` and open `wide.mp4` to inspect the full pictures.

To repeat the [five-shot experiment](#a-harder-1080p-test), run `python scripts/field/measure_tracking.py` after the recordings from `long_edit.py` are cached. It uses the full-resolution forest, ocean and takeoff recordings. Chrome runs offline with all three takes, with the ocean file missing and with a second version of the forest recording. Look in the printed output directory for the input videos, the expected path in `truth.json` and one `*-scores.json` per run with a result for each frame.

To check just the public app offline, download [the Wide HTML](https://spikeyang1030-maker.github.io/spliceback/wide/) and pass its path to `node scripts/verify_wide.mjs` after installing the npm dependencies. The independent movie comparison additionally needs the regenerated sources and edit manifest.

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

### Check the portrait project

After running `node scripts/verify_tracking.mjs`, use an MLT build with the affine filter and FFV1 encoder. Render from the extracted folder so the project can find its three takes.

```sh
python -m zipfile -e .cache/track-check/SpliceBack-portrait.zip .cache/portrait-render
cd .cache/portrait-render
melt -silent portrait.mlt -consumer avformat:portrait.mkv vcodec=ffv1 pix_fmt=yuv420p an=1 real_time=-1 threads=2
cd ../..
python scripts/verify_shotcut_portrait.py sample .cache/portrait-render/portrait.mkv
```

The [Shotcut GUI test](../.github/workflows/shotcut.yml) uses a separate 96-frame exercise created from the bundled road-trip footage. It opens the project on a disposable Linux desktop, splits a moving shot, saves, reopens and splits the other shot. The [checker](../scripts/verify_shotcut_portrait.py) reads the clip ranges and keyframes, then compares renders before and after each save using the system MLT renderer. It does not drag keyframes in the filter panel.

### Rebuild the comparison

The [comparison files](reveal/) are ready to open offline. Keep the directory intact, including the `takes` subdirectory, and open `index.html`. To check them in Chrome without downloading the original recordings, run `node scripts/verify_reveal.mjs docs/reveal` after `npm ci --ignore-scripts`.

To regenerate the video, poster and thumbnails, run the four-shot build above and the following commands. They use the actual movie exported after linking the missing take. The packer also accepts the full render from `verify_wide.mjs` as its first argument. Both inputs must be silent, 240 frames at 24 fps and in the same shot order. This comparison is specific to the four-shot fixture.

```sh
python -m pip install imageio-ffmpeg==0.8.2
node scripts/verify_add_takes.mjs
python scripts/field/reveal.py .cache/add-takes/restored.mp4 .cache/wide-demo/offset.mp4 .cache/reveal
```

To inspect the regenerated files, copy `index.html`, `reveal.css`, `reveal.js`, `take.js` and the `takes` directory from `docs/reveal` into `.cache/reveal` and run `node scripts/verify_reveal.mjs .cache/reveal`. The poster is frame 55. The thumbnails use frames 0, 55, 118 and 185.

### Check later additions

The [offline browser exercise](../scripts/verify_add_takes.mjs) checks the share link, cancellation, a split inside a gap, a deliberately retained shot, per-range selection, the rendered movie, undo across the two editing views and saved trims. The small road-trip check above also searches a previously added file and validates the resulting MLT.

```sh
node scripts/verify_add_takes.mjs
python scripts/verify_portrait.py .cache/wide-demo/takes .cache/wide-demo .cache/add-takes/restored.mp4
```

After the long runs above, repeat the two-batch measurements. Each fixture receives separate `batch-0.json` and `batch-1.json` reports.

```sh
python scripts/field/long_edit.py --offline --seed 2440867 --output .cache/batch-sources
python scripts/field/portrait.py .cache/batch-sources --long --seed 2442511 --output .cache/batch-new
node scripts/measure_portrait.mjs --batches .cache/portrait-final .cache/batch-new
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
