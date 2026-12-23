# Can it find a one-frame jump?

At 24 fps a missing frame lasts less than 42 ms. If the editor skipped
one frame and then repeated a different one two seconds later, both ends
of the shot still line up. A single placement can look convincing while
pointing to the wrong frames in the middle.

## Try one real shot

[**Run the comparison in your browser**](https://spikeyang1030-maker.github.io/spliceback/jumps/#en)
· [中文](https://spikeyang1030-maker.github.io/spliceback/jumps/#zh)

The station recording in the default plan makes a compact test. In the
6.7-second excerpt, frame 175 of the original plays twice. Later the edit
skips frame 230. The clip was selected to show a successful recovery.
We encoded this cut list again on its own, so the compression can differ
from the longer movie.

**Run both versions** starts the two matching workers in sequence. Each
receives only two video files. The surrounding page compares the returned
placements with the plan. At 24 fps in Chrome on Windows, 0.5.0 left
all 160 frames pending with no incorrect placements. The second worker
linked all 160 correctly. Use the buttons to seek to the repeat or skip.
The overlaid source frame comes from the second worker's result. The
arrows below the video show the expected answer. Download both clips
and the JSON output to inspect the comparison.

The [builder](../scripts/field/jump_demo.py) checks the SHA-256 digest
of each embedded worker before creating the page. Use the same source
directory and release HTML as in [the longer test](#how-to-reproduce).
The second HTML comes from `npm run build` at
[commit c953559](https://github.com/spikeyang1030-maker/spliceback/commit/c9535599b85118cc14538c419f1f06e72c88f33c).
Pass that build as an optional third argument if the local worker has changed.

```sh
python scripts/field/jump_demo.py .cache/long-field .cache/before.html
node scripts/verify_jumps.mjs
```

Open `dist/jumps/index.html` in desktop Chrome or Edge. The file includes
both workers, the [station footage by Taurus Media Technik](https://commons.wikimedia.org/wiki/File:Video_Codec_Test_station2_1080p25.y4m.webm)
([CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)), its
silent 720p edit and the license notices. It runs offline.

## An example you can check

In the default test the plane takes off in three pieces. Read the ranges
as zero-based frame numbers with the end excluded.

| Finished edit | Original `takeoff.mp4` | What happened |
| --- | --- | --- |
| 1760–1809 | 92–141 | Play normally |
| 1809–1862 | 142–195 | Skip frame 141 |
| 1862–1920 | 194–252 | Repeat frame 194 and continue |

[0.5.0](https://github.com/spikeyang1030-maker/spliceback/releases/tag/v0.5.0)
put the repeat at 1863. The new pass put it at 1862. These numbers are
from the exported OpenTimelineIO tracks, before any manual review.

## What the test measures

The [generator](../scripts/field/jump_cuts.py) chooses one 160-frame
window in each of [nine recordings](long-edit.md). It uses the same
nine windows three times in the same order.

1. **Intact** plays them straight through.
2. **One frame** skips a frame then repeats one, or does the reverse.
3. **Insert** shifts by two to six frames, briefly cuts to the opposite
   offset, then goes back into sync. Inserts last 1–12 frames.

The three-minute movie has 72 shots and 71 boundaries. There are 26
changes of file and 45 jumps within the same file. We encode the entire
sequence at 720p and again at 360p. All source clips are 720p at 24 fps.
Chrome opens only the videos with networking disabled. The
[scorer](../scripts/verify_random.mjs) reads the downloaded OTIO file
and compares every output frame with the original plan outside Chrome.

- **Correct** requires the right source and exact frame number.
- **Pending** plays from the finished edit. **Wrong** is an automatic
  placement at a different file or frame.
- **Exact shot** requires the right file, in point and both boundaries
  in one clip. A jump is **found** at the exact frame, and **verified**
  only if both neighboring frames also link correctly.

## Results on six edits of familiar footage

We used the default edit and seed 6815059 to develop the search.
Seeds 5087081 and 4916023 then exposed a one-frame insert that the
initial pass missed. We added a check at the first and last frame of
each piece and counted these edits as development data too.

We drew **3291485 and 7557478 after fixing all the rules**. These change
the source windows, the order of recordings, jump sizes and directions,
cut points and insert lengths. They reuse the same nine recordings.
The comparison ran in Chrome 159.0.8154.113 on Windows.

### 720p, 4,320 frames per row

| Edit | Build | Correct | Pending | Wrong | Exact shots / 72 | Jumps found / 45 | Verified / 45 | Extra cuts | Pieces to review |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Default | 0.5.0 | 3,204 | 1,005 | 111 | 34 | 23 | 15 | 4 | 11 |
| Default | Jump pass | 3,923 | 397 | 0 | 58 | 45 | 27 | 0 | 14 |
| 6815059 | 0.5.0 | 3,397 | 812 | 111 | 36 | 26 | 19 | 8 | 14 |
| 6815059 | Jump pass | 3,728 | 592 | 0 | 54 | 43 | 26 | 2 | 17 |
| 5087081 | 0.5.0 | 3,420 | 801 | 99 | 38 | 27 | 20 | 4 | 10 |
| 5087081 | Jump pass | 3,707 | 613 | 0 | 55 | 44 | 27 | 0 | 16 |
| 4916023 | 0.5.0 | 3,399 | 877 | 44 | 40 | 26 | 20 | 5 | 10 |
| 4916023 | Jump pass | 3,756 | 564 | 0 | 57 | 42 | 30 | 1 | 13 |
| 3291485 | 0.5.0 | 3,362 | 914 | 44 | 41 | 27 | 22 | 3 | 9 |
| 3291485 | Jump pass | 3,683 | 637 | 0 | 55 | 42 | 29 | 1 | 15 |
| 7557478 | 0.5.0 | 3,421 | 793 | 106 | 40 | 27 | 23 | 5 | 9 |
| 7557478 | Jump pass | 3,726 | 593 | 1 | 57 | 41 | 32 | 3 | 13 |

In the two held-out edits the app linked **7,409 of 8,640 frames
correctly**, up from 6,783. It found 83 of the 90 jumps, including
33 of the 36 one-frame jumps. The intact sections kept all 2,880
frames correct.

Of the 150 frames previously linked incorrectly, 14 became correct
and 135 went back to review. Both builds put one cut at frame 2964
instead of 2965 in the last edit. Frame 2964 should still show
`clock.mp4` frame 416. Both used frame 422 instead.

The number of frames needing a decision fell from 1,707 to 1,230,
spread over **28 pieces instead of 18**. Of the previously correct
frames, 477 went back to review. Another 1,089 previously pending
frames became correct. Inspect the edges even on linked clips.

### 360p against 720p originals

The new [motion pass](matching.md#a-skip-or-repeat-inside-one-take)
requires equal dimensions. We checked that the two builds emitted identical
automatic placements and boundaries at half resolution.

| Edit | Correct | Pending | Wrong | Jumps found / 45 | Extra cuts |
| --- | ---: | ---: | ---: | ---: | ---: |
| Default | 1,193 | 3,127 | 0 | 16 | 16 |
| 6815059 | 1,446 | 2,873 | 1 | 14 | 23 |
| 5087081 | 1,304 | 3,016 | 0 | 18 | 17 |
| 4916023 | 1,770 | 2,495 | 55 | 14 | 15 |
| 3291485 | 1,645 | 2,668 | 7 | 18 | 15 |
| 7557478 | 1,599 | 2,720 | 1 | 21 | 13 |

In the proxy for seed 4916023, 51 consecutive frames from the forest recording
are one frame early. Prefer a full-size export when timing matters.
For a missed jump, open **Review timeline**, move to the first frame
after the cut and use **Split here** before correcting the two in points.

## How to reproduce

Use the same [setup and source preparation](long-edit.md#reproduce-the-test)
through `python scripts/field/long_edit.py` to create `.cache/long-field`.
Save the [0.5.0 single-file app](https://github.com/spikeyang1030-maker/spliceback/releases/download/v0.5.0/SpliceBack.html)
as `.cache/before.html`. Run these commands from the repository root.

```sh
python scripts/field/jump_cuts.py .cache/long-field
node scripts/verify_random.mjs .cache/jump-controls .cache/before.html .cache/jump-controls/before.json --jumps
node scripts/verify_random.mjs .cache/jump-controls dist/SpliceBack.html .cache/jump-controls/after.json --jumps
```

For a seeded test replace the first line with the command below and
use `.cache/jump-seeded` in place of `.cache/jump-controls` in both
scoring commands. Choose a separate output directory for each seed.

```sh
python scripts/field/jump_cuts.py .cache/long-field --output .cache/jump-seeded --seed 3291485
```

Each JSON file contains both resolutions, the list of missed and extra
boundaries, automatic placements, review candidates and a `controls`
breakdown for the three sections. To run the smaller generated pan,
duplicate source, insert and clip-edge checks without media downloads,
use `node --experimental-strip-types --test tests/jump-matcher.test.ts`.
