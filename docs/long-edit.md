# Recover a three-minute edit from nine recordings

[**Drag between a 360p edit and the new 720p render**](https://spikeyang1030-maker.github.io/spliceback/restore/)

The original project is missing. We give the app a compressed movie and nine
unordered source files. Can it find the exact frame of each take, including
shots used more than once?

The app sees only the videos. Outside the browser, the test compares the
downloaded OpenTimelineIO file with the original cut list. Both the source
filename and the frame number have to match. Unresolved shots play from
the finished movie and earn no credit. All ranges start at zero and exclude
the out point.

## Results

Two different cut lists, each with 72 shots and 4,320 frames. Each takes
three minutes to play. The nine recordings are the same in both tests.
We used the first cut and additional development cuts to investigate errors.
We picked the second seed **after** fixing the matching rules. This tests a
new edit of familiar material. It cannot tell us how other cameras or
projects will behave.

| Cut / resolution | Build | Exact frames | Unlinked | Wrong | Exact shots / 72 | Segments to review | Extra cuts |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 432079 / 720p | 0.3 | 3,651 | 562 | 107 | 59 | 12 | 1 |
| 432079 / 720p | 0.4 | 3,906 | 414 | 0 | 63 | 10 | 1 |
| 432079 / 360p | 0.3 | 2,654 | 1,621 | 45 | 40 | 42 | 13 |
| 432079 / 360p | 0.4 | 2,670 | 1,650 | 0 | 41 | 43 | 13 |
| 703619 / 720p | 0.3 | 3,794 | 452 | 74 | 62 | 8 | 1 |
| 703619 / 720p | 0.4 | 3,853 | 467 | 0 | 63 | 10 | 2 |
| 703619 / 360p | 0.3 | 2,423 | 1,720 | 177 | 40 | 38 | 11 |
| 703619 / 360p | 0.4 | 2,492 | 1,828 | 0 | 42 | 40 | 11 |

All runs located all 71 actual boundaries. An **exact shot** needs both
boundaries, the correct source and the exact in point in one unsplit clip.
An extra boundary can split one real shot into several review segments.
Every wrong link observed here used the right file at the wrong time.

A train station with little movement fooled the earlier timing test.
In the compressed edit a pendulum could look right five seconds away.
The [new timing check](detail.md) looks for competing cycles as well as
nearby frames. Its caution costs coverage. On the [shorter edits](validation.md)
more shots now need a human. The lack of wrong links in these runs gives
no guarantee about any other edit.

On Windows with Chrome 159.0.8154.113, recovery took 17.8 and 18.3 seconds
for the new 720p runs and 12.2 and 12.0 seconds for 360p. These are single
measurements from **Recover timeline** to the workspace becoming ready,
including decoding 3,524 frames of source material. File selection, demo
startup, export and rendering are excluded. Other workloads were running.

## Which suggestion comes first?

### Try eight seconds of repeating motion

[Download the exercise · 11.5 MB](https://spikeyang1030-maker.github.io/spliceback/SpliceBack-Review.zip) and unzip it. In the [online editor](https://spikeyang1030-maker.github.io/spliceback/), select **Open footage**. Use `finished.mp4` as the edit and both `turbines.mp4` and `clock.mp4` as the takes. Recover the timeline. Click **Review** on the first shot and compare the frames at both ends.

On our test machine both editors split the three shots into five pending
segments. In 0.4.0 none of the five first choices was correct. In the new
preview all five were correct. The first two start at turbine frames 227 and
248, the clock starts at 159, and the last two start at turbine frames 104
and 121. **Apply & next** accepts one choice at a time. Use **Apply to shot**
for the last one. Choose **Trim shots** in the same tab. On shot 03, click
**Bring back 2 seconds**. The clock should now start at frame 111. Choose
**Save project → Download project** and close the tab. In the
[recut preview](https://spikeyang1030-maker.github.io/spliceback/cut/),
open **Use my footage** with that JSON and the same three videos. The
reopened edit should still be ten seconds long, ready to render at 720p.

This example was selected to illustrate an improvement. The mistakes
below show why it still needs review. Source videos are silent 24 fps
derivatives of [Wind farm video by Wikideas1](https://commons.wikimedia.org/wiki/File:Wind_farm_video.webm)
and [Mechanical movement of pendulum clock by Darklanlan](https://commons.wikimedia.org/wiki/File:Mechanical_movement_of_pendulum_clock.webm),
both marked [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
After generating `.cache/review-fresh` below, reproduce the ZIP and the
offline browser session with these commands.

```sh
python scripts/field/review.py .cache/review-fresh
node scripts/verify_exercise.mjs
```

### Results on the three-minute edits

If a shot needs a human decision, how often is the first suggestion right?
We compared the [0.4.0 editor](https://github.com/spikeyang1030-maker/spliceback/releases/download/v0.4.0/SpliceBack.html)
with the [motion-based ordering](matching.md#ordering-suggestions-for-manual-review).
Each browser run opened the media offline, exported OTIO and saved the review
project. We scored the choices in the downloaded project. The app never
saw the original cut list.

| Edit and size | Pending segments | First, 0.4.0 | First, new | Top four, 0.4.0 | Top four, new |
| --- | ---: | ---: | ---: | ---: | ---: |
| 432079 at 720p | 10 | 7 | 10 | 8 | 10 |
| 432079 at 360p | 43 | 9 | 35 | 13 | 40 |
| 703619 at 720p | 10 | 8 | 10 | 8 | 10 |
| 703619 at 360p | 40 | 6 | 34 | 12 | 36 |
| 9559867 at 720p | 9 | 5 | 6 | 6 | 6 |
| 9559867 at 360p | 39 | 5 | 35 | 10 | 38 |

We used the first two edits during development. After fixing the ordering
rules, we drew **9559867** for a new edit of the same recordings. In its
two encodes the first suggestion was correct for **41 of 48** pending
segments, up from **10 of 48**. Three more had the right position as a
second choice. Two one-frame gaps had no suggestions. Two station segments
had no exact choice. These six runs use only nine source videos.

We counted a segment only if the suggested file and starting frame explained
the entire interval, including both ends. A recovered shot can split into
multiple segments. Gaps count even if the list is empty. A correct suggestion
still requires confirmation. In three candle segments from the first two
edits the correct choice moved from first to second, one frame behind the
new leader.

For all six comparisons the automatic placements, statuses and boundaries
read back from OTIO stayed identical. All earlier suggestions were still
available. The new edit itself had 64 exact automatic shots at 720p and 42
at 360p, out of 72. In the review view use **Next unresolved**, scrub
through both ends, then **Apply & next** to accept one decision at a time.

To reproduce the last two rows, install the dependencies below and save the
0.4.0 HTML as `.cache/stable.html`. Use the current repository's test script
for both runs. The results include the pending segments and their ranked
choices under `records[].suggestions`.

```sh
python scripts/field/long_edit.py --seed 9559867 --output .cache/review-fresh
node scripts/verify_random.mjs .cache/review-fresh .cache/stable.html .cache/review-fresh/before.json
node scripts/verify_random.mjs .cache/review-fresh dist/SpliceBack.html .cache/review-fresh/after.json
```

## Reproduce the test

Use Node.js 24, npm, desktop Google Chrome and a Python virtual environment.
Run from the repository root. The fixtures were generated with Python 3.14.5.

```sh
npm ci --ignore-scripts
npm run build
python -m pip install av==19.1.0 Pillow==13.0.0 numpy==2.5.5
python scripts/field/long_edit.py
node scripts/verify_random.mjs .cache/long-field --mlt
python scripts/field/long_edit.py --offline --seed 703619 --output .cache/long-confirm
node scripts/verify_random.mjs .cache/long-confirm
```

The [generator](../scripts/field/long_edit.py) downloads 67,547,900 bytes
from Wikimedia Commons on an empty cache. The CC0 recording credits and
file pages are in [field test](field.md#downloads-and-rights) and
[validation](validation.md#recordings-and-download-size). Both loaders
check sizes and SHA-256 digests. The three WebMs go to `.cache/field`,
the other six to `.cache/validation/originals`. Reuse both with `--offline`.
Each generated set uses about 98 MB. Reruns replace generated files.

We convert each take to 1280 × 720 at 24 fps, adding side bars where needed.
At each tick the sampler takes the first frame at or after that time.
We use one decoder thread because the VP8 station file gave slightly
different decoded pixels with multiple threads on this machine. The
generator verifies every presentation time. Each source is used eight
times, with no adjacent shots from the same file. Durations range from
24 to 96 frames. Shots can overlap in the original. The two edits for
each seed use the same decoded H.264 source frames with separate encodes.
The libx264 preset is veryfast with a maximum GOP of 24. CRF is 19 for
the normalized takes, 24 for the 720p movie and 32 for the 360p movie.

The [offline Chrome test](../scripts/verify_random.mjs) saves `results.json`
inside each directory. To score the [earlier build](https://github.com/spikeyang1030-maker/spliceback/releases/tag/v0.3.0)
on exactly the same media, save its HTML as `before.html` and run

```sh
node scripts/verify_random.mjs .cache/long-field before.html .cache/long-field/before.json
node scripts/verify_random.mjs .cache/long-confirm before.html .cache/long-confirm/before.json
```

## Inspect the restored frames

The `--mlt` option also downloads the 360p edit's original-size project
as `recovered.mlt`. Use only the project generated by this local test.
The following optional step needs MLT's `melt` command and about 1.1 GB
for a lossless video. Run each line in order, starting at the repository root.

```sh
cd .cache/long-field
melt -silent recovered.mlt -consumer avformat:recovered.mkv vcodec=ffv1 pix_fmt=yuv420p an=1 real_time=-1 threads=2
cd ../..
python scripts/verify_restore.py
```

[The verifier](../scripts/verify_restore.py) checks that every MLT entry
agrees with the OTIO export and that both decoded movies have the expected
4,320 timestamps and dimensions. It extracts three successful examples to
`.cache/long-field/stills`. The web comparison uses those decoded frames,
saved as PNGs. The right side comes from the MLT render. The original
source serves only as an independent check.

| Recording | Finished frame | Source frame | Creator |
| --- | ---: | ---: | --- |
| [Shanghai at night](https://commons.wikimedia.org/wiki/File:Timelapse_de_nuit_de_la_vue_du_quartier_de_Lujiazui.webm) | 138 | 149 | Tomtoom03 |
| [Pileated woodpecker](https://commons.wikimedia.org/wiki/File:Pileated_Woodpecker.webm) | 231 | 335 | E1754 |
| [Canada goose family](https://commons.wikimedia.org/wiki/File:Canada_goose_family.webm) | 32 | 88 | Packer1028 |

For these frames the mean squared error of horizontal luma differences
between the render and the normalized source rounded to 0.000. Against
the resized 360p movie it was 78.050, 30.625 and 13.712 respectively.
This checks detail in three selected frames. It does not measure the
quality of the other shots. The [smaller demo](export.md#use-the-original-resolution)
checks all 240 frames of an edit including a deliberate low-resolution fallback.
