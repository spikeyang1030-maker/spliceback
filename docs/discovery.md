# Which file is the finished edit?

[Try the four videos](https://spikeyang1030-maker.github.io/spliceback/find/#en) · [打开中文示例](https://spikeyang1030-maker.github.io/spliceback/find/#zh) · [Use your own footage](https://spikeyang1030-maker.github.io/spliceback/local/#en)

An editor hands you a folder of camera files and exports. The names are just numbers. In **Open videos together**, choose the videos in one selection, review the suggested file, then press **Recover timeline**. All other files in the group become candidate takes. You can change the choice before starting. If you already know the edit, the two separate inputs skip discovery.

In the example, click the file names under the preview to visit a matching sequence from each take. The longest video is a camera take. The ten-second edit cuts between a skyline, a family of geese, a station and the same skyline later in the recording. Download the four videos to try renaming, reordering or withholding files. All four are silent 640 × 360 H.264 clips at 24 fps, derived from [CC0 footage](wide-credits.txt). The 4.7 MiB Find HTML embeds the videos. The separate Local HTML contains no sample media. Both run offline in desktop Chrome and Edge with WebCodecs.

## What makes a suggestion

The [worker](../src/worker.ts) reads display sizes and presentation timestamps. If there's exactly one 9:16 video and all the others are 16:9, it suggests that file **by shape alone** and offers full-height landscape recovery. Confirm the crop mode before proceeding. The two separate inputs also offer this option after the file check. An incompatible set goes to file review.

With at least three compatible files on the same frame grid, the [picture search](../src/core/find-edit.ts) looks for continuous spans in two or more *other* files. No filename, file size, duration ranking, modification time or expected cut list is used to select an edit.

1. Decode each file into the same 16 × 9 frame signatures used for ordinary recovery. Build one [search index](../src/core/frame-index.ts) for the group. Exclude the query file before keeping the closest hits so its own pictures cannot fill the shortlist.
2. Probe the middle of each non-overlapping block of 12 frames and check the whole span at the proposed offset. Skip very still blocks and those with more than one plausible origin. Require the ordinary continuity score to reach 0.86. This score measures picture similarity.
3. Count only files with at least two supported blocks. They must explain at least half of the candidate together. Check whether a supposed take appears in its entirety as one continuous extract of the candidate. Such an extract supplies no vote. A shot repeated several times can still provide evidence.
4. Look for aligned versions of the same movie. Compare up to nine evenly spaced blocks when the shorter file is at least 90% as long. If at least three quarters agree, decline candidates supported by the pair or having such a copy themselves. Multiple surviving candidates also leave the choice open.

The preview jumps to one tested block per contributing file. These jumps are approximate. After confirmation the editor matches the timeline separately, reusing the group's decoded signatures when available. Cancelling closes the preview and discards the worker. Picking a file early takes precedence over a later suggestion.

**Limits.** The check can miss short edits, very static footage, titles, speed changes, crops and exports made from one source. Multiple cuts of the same recordings can confuse it. A longer master and shorter extracts can be visually indistinguishable from an edit and its takes. The suggestion never opens a project on its own. Use normal-speed hard cuts at one constant frame rate. The existing total limit of 120,000 frames and 128 takes still applies.

## Measurements

We used the [nine recordings](long-edit.md) to build two 72-shot, three-minute edits. Seed 703619 was used during development. We generated seed 271809 after fixing the selection rules. It uses the same recordings in a different order with different ranges. The browser received only videos with neutral names and uniform file timestamps. In each run the edit was mixed with its nine takes. The ground truth stayed outside the browser.

| Seed | Edit | Suggested file | Exact frames | Wrong frames | Unlinked frames |
| --- | --- | --- | ---: | ---: | ---: |
| 703619 | 720p | Correct | 3,853 | 0 | 467 |
| 703619 | 360p | Correct | 2,492 | 0 | 1,828 |
| 271809 | 720p | Correct | 3,828 | 0 | 492 |
| 271809 | 360p | Correct | 2,957 | 0 | 1,363 |

For each row we accepted the suggested file and checked all 4,320 timeline frames against the cut list. A frame earns credit only when both the recording and the exact source frame agree. The lower-resolution edit was identified correctly even when many individual frames still needed review. In each seed, two extra runs with both versions present and with only original takes produced no automatic choice. These figures describe the fixtures in offline Chrome 159 on Windows. They do not estimate accuracy on other footage.

## Repeat the checks

From the repository root with Node 24, Chrome and a Python virtual environment, run the following commands. The short tests use local CC0 derivatives. The optional long tests download the nine recordings on the first run.

```sh
npm ci --ignore-scripts
python -m pip install av==19.1.0 Pillow==13.0.0 numpy==2.5.5
python scripts/field/wide_demo.py
python scripts/field/find_demo.py
npm run build -- --local-only --find
node scripts/verify_discovery.mjs --wide --find
```

The [browser test](../scripts/verify_discovery.mjs) checks the role choice, manual overrides, dismissal, the downloaded examples, all four cut points and saved-project equivalence with separate input selection.

```sh
python scripts/field/long_edit.py --seed 703619 --output .cache/long-confirm
python scripts/field/long_edit.py --offline --seed 271809 --output .cache/discovery-holdout
node scripts/field/check_discovery.mjs .cache/long-confirm .cache/discovery-holdout
```

In the [long test](../scripts/field/check_discovery.mjs), indices start at zero. A value of `-1` means no file was selected. The script reports missed suggestions separately from wrong selections and prints the downstream frame counts for every correct choice.
