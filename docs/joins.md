# Was that really a cut?

[Open the clock in English](https://spikeyang1030-maker.github.io/spliceback/join/#en) · [中文练习](https://spikeyang1030-maker.github.io/spliceback/join/#zh)

A low-resolution export can make one shot look like several. The **Review
together** preview lets you check the apparent cuts against one stretch of the
original take. The [0.5.0 release](https://github.com/spikeyang1030-maker/spliceback/releases/tag/v0.5.0)
predates this feature.

## Try the clock

1. Open the exercise in desktop Chrome or Edge. The two videos are embedded.
   Choose **Review together**. Step backward and forward across the highlighted
   cut. Toggle **Difference** or drag the slider to check the rest of the shot.
2. If you see a skip or repeat, choose **Review separately** or close the
   dialog. To try the continuous placement, click **Join & link 2 shots**.
   **Undo** restores both decisions in one step.
3. Select **Trim shots → Bring back 2 seconds** and render an MP4.
   Use **Get sample media** in the review pane to download the inputs.

<details>
<summary>Check your result</summary>

The 360p export has 80 frames at 24 fps. It comes from one uninterrupted
part of the 720p recording. Chrome split it at frame 37 during recovery.
We chose this example because it exhibits that failure.

Before confirmation, an OTIO export uses the finished file twice, over
`[0,37)` and `[37,80)`. Joining replaces those two clips with
`clock.mp4 [294,374)`. Extending the shot changes the range to
`[246,374)`, giving 128 frames. Frame numbering starts at zero and excludes
the end. The cut list stays outside the app.

Footage by [Darklanlan](https://commons.wikimedia.org/wiki/File:Mechanical_movement_of_pendulum_clock.webm),
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Both files are
silent, resized H.264 encodes.

</details>

## Why the editor asks

Adjacent pieces can have plausible in points that line up perfectly, even
across a real jump. One example comes from the 360p [jump fixture](jumps.md)
with seed `4916023`. Both groups start with the same three candidate positions
in `turbines.mp4`.

| Finished frames | First choices | What the cut list says | Offered? |
| --- | --- | --- | --- |
| 320–479 | 56, 96, 135 | One continuous shot | Yes |
| 1760–1919 | 56, 96, 135 | Jumps at 1819 and 1877 | No |

The [check](../src/core/continuity.ts) runs on the existing decoded samples.
It considers whole runs of ambiguous pieces whose candidates all point to
the same file. Each piece must have at least five frames and the group
needs at least sixteen. A neighboring placement pointing to the same take
can veto the group.

* Each part independently searches for the best alignment of frame-to-frame
  changes. All winners must imply the same offset.
* Search covers up to 1,024 positions per part, less for long edits. Listed
  candidates are checked even when they fall outside the band. More than
  64 distinct full-length placements from the proposal and lists cause the
  check to abstain.
* The combined motion score must beat its closest tested rival by more than
  0.04. A nearby shift beating it by more than 0.08 in a ten-change window
  vetoes the suggestion. The whole placement must also pass RGB checks.

This is a bounded search. Repeated action, compression and short jumps can
still fool it. Check every cut. The image similarity percentage measures RGB
agreement. It cannot tell you the probability of correct timing.

Suggestions never modify the timeline on their own. Saving records your
decisions. Reopening a project gives you **Check for joins** where applicable,
so you can inspect footage again without rerunning automatic recovery. A
new manual split in the current session suppresses the original suggestion
until undone. The saved format has no history of how a boundary was made.

## Measure the effect of accepting every suggestion

We fixed the checks, then generated three new three-minute edits of the
[same nine recordings](long-edit.md), each at 720p and 360p. Seed `788502`
uses the ordinary edit generator. The other two include deliberate skips
and repeats from the same take. These are controlled re-encodes. We have
no estimate for unseen cameras or projects.

[The script](../scripts/measure_joins.mjs) opens only the videos in offline
Chrome, exports OTIO, visits the proposed cuts, accepts every group through
the UI and exports again. Node compares both downloads to the cut list. A
group must have the correct file and every frame offset, and cross no real
cut. It also checks that all untouched clips retain their timings and sources.
The second export simulates blanket acceptance to expose errors. A person
using the editor should inspect the images first.

### 360p exports against 720p takes

| Seed | Groups | Extra cuts removed / present | Unresolved pieces before → after | Frames newly linked correctly | Wrong frames before → after |
| --- | ---: | ---: | ---: | ---: | ---: |
| 788502 | 6 | 8 / 16 | 43 → 29 | 435 | 0 → 0 |
| 2093254 | 1 | 1 / 9 | 32 → 30 | 160 | 20 → 20 |
| 1421529 | 1 | 1 / 12 | 31 → 29 | 160 | 99 → 99 |
| **Total** | **8** | **10 / 37** | **106 → 88** | **755** | **119 → 119** |

All eight proposals were correct in this small test. Of 12,960 frames,
5,937 were correctly linked before, 6,692 after. **6,149 frames were still
unresolved.** The 119 wrong links were already present in the first
export. This feature only examines undecided pieces.

### 720p exports against 720p takes

No group passed. Across the three edits, 42 pieces stayed unresolved and
10 extra cuts remained. Both exports had 11,366 correctly linked frames,
1,594 pending and zero wrong.

## Reproduce

Follow [the setup](long-edit.md#reproduce-the-test) through generation of
`.cache/long-field`. Run from the repository root using Chrome with H.264.
The recorded tests used Chrome 159.0.8154.113 on Windows.

```sh
python scripts/field/clock.py .cache/long-field
node scripts/build.mjs --clock
node scripts/verify_join.mjs .cache/join-test --clock
python scripts/field/long_edit.py --offline --seed 788502 --output .cache/join-788502
python scripts/field/jump_cuts.py .cache/long-field --seed 2093254 --output .cache/join-2093254
python scripts/field/jump_cuts.py .cache/long-field --seed 1421529 --output .cache/join-1421529
node scripts/measure_joins.mjs .cache/join-788502 .cache/join-2093254 .cache/join-1421529
```

The clock editor is `dist/SpliceBack-Clock.html`. Each measured directory
gets a `joins.json` with both exported timelines, all accepted intervals
and frame counts. Replace a jump seed with `4916023` to check the turbine
example. Unit tests in [continuity](../tests/continuity.test.ts) and
[join](../tests/join.test.ts) run without any footage.
