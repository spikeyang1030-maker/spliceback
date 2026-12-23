# Validate reconstruction on six recordings

This optional experiment tests 12 edits at two export qualities. The six
recordings are separate from the three used in the [field test](field.md).
Each edit uses all six, so the comparison includes camera movement, dim
scenes, repeated motion and changes in lighting.

## Run the experiment

Use Node.js 24 or newer, installed Google Chrome and a Python virtual
environment. The generator was tested with Python 3.14.5. Run these commands
from the repository root.

```sh
npm ci
npm run build
python -m pip install av==19.1.0 Pillow==13.0.0
python scripts/field/validation.py
node scripts/verify_random.mjs .cache/validation
```

Only the [fixture generator](../scripts/field/validation.py) downloads the
recordings. It stores the WebMs under `.cache/validation/originals/` and
writes six source MP4s, 24 reference MP4s, their individual JSON plans and
the combined `manifest.json` in `.cache/validation/`. Allow about 80 MiB
for this directory. Git ignores it.

To rebuild from cached originals, run
`python scripts/field/validation.py --offline`. The generator checks the
size and SHA-256 digest of each original before decoding. Offline mode
fails if a file is missing. A digest mismatch stops either mode. Rerunning
the generator replaces the generated videos and plans. Use `--output DIR`
to keep a separate set of originals and generated files.

To compare builds, reuse the same MP4s. The [browser test](../scripts/verify_random.mjs)
accepts the fixture directory, then an optional HTML file and an optional
output JSON path. For example, save two builds as `before.html` and
`after.html` and run the following commands.

```sh
node scripts/verify_random.mjs .cache/validation before.html .cache/validation/before.json
node scripts/verify_random.mjs .cache/validation after.html .cache/validation/after.json
```

The defaults are `dist/SpliceBack.html` and `.cache/validation/results.json`.
The test runs Chrome offline, supplies the media files to the app and reads
its automatic OpenTimelineIO exports. Node compares those exports with the
expected cuts. The JSON report includes the Chrome version, totals by
profile and a record for each reference.

## Recordings and download size

An empty cache requires **53,670,542 bytes** of video from Wikimedia Commons.
Each linked file page lists the [CC0 1.0 Universal public domain dedication](https://creativecommons.org/publicdomain/zero/1.0/).
The [source list](../scripts/field/sources.json) pins the original download
URLs, byte counts and SHA-256 digests.

| Source | Recording and rights statement | Creator | Bytes |
| --- | --- | --- | ---: |
| `station` | [Munich railway station](https://commons.wikimedia.org/wiki/File:Video_Codec_Test_station2_1080p25.y4m.webm) | Taurus Media Technik | 8,012,060 |
| `clock` | [Pendulum clock mechanism](https://commons.wikimedia.org/wiki/File:Mechanical_movement_of_pendulum_clock.webm) | Darklanlan | 4,084,050 |
| `skyline` | [Lujiazui at night](https://commons.wikimedia.org/wiki/File:Timelapse_de_nuit_de_la_vue_du_quartier_de_Lujiazui.webm) | Tomtoom03 | 12,711,632 |
| `takeoff` | [Takeoff from Kolkata](https://commons.wikimedia.org/wiki/File:Takeoff_Kolkata.webm) | Shyamal | 16,571,617 |
| `turbines` | [Pioneer Prairie Wind Farm](https://commons.wikimedia.org/wiki/File:Wind_farm_video.webm) | Wikideas1 | 11,898,039 |
| `candle` | [Blue candle](https://commons.wikimedia.org/wiki/File:Blue_candle_burning.webm) | Jahobr | 393,144 |

## How the edits are made

Starting one second into each original, the [sampler](../scripts/field/build.py)
takes the first available frame at or after each target time. Each silent
source contains 144 frames at 24 fps. Direct resizing to 640 × 360 stretches
the clock and candle recordings to 16:9. The skyline recording is already a
time-lapse. All edits play the normalized frames at normal speed.

Seed `517943` fixes the shot choices. In each of four rounds, the generator
randomly pairs the six sources. Each pair determines which two sources
receive jump cuts in one edit. All six sources appear in random order,
with each of the two selected sources split into two shots. This produces
eight shots per edit. The file selection order is shuffled independently.

Shot lengths range from 10 to 60 frames inclusive. The generator draws
an in-point that fits the source, excluding a seamless continuation at a
jump. Source ranges can overlap or run in a different order between shots.
The plans use zero-based frames and exclusive out-points.

| Video | Dimensions | H.264 constant rate factor |
| --- | --- | ---: |
| Normalized source | 640 × 360 | 19 |
| Normal reference | 640 × 360 | 24 |
| Proxy reference | 426 × 240 | 32 |

Both reference encodes start from the same decoded source frames. The
generator uses libx264 with the medium preset, 4:2:0 sampling and a maximum
keyframe interval of 24. It checks the video format and every presentation
timestamp after encoding.

## Interpret the report

Every reference frame counts once. A correct link needs both the expected
source and exact frame number. A wrong link selects a different source or
offset. Unlinked frames include both missing and ambiguous results, even
when the reference fallback plays correctly.

A cut hit requires an exact boundary position. A verified cut also needs
correct links on both sides. The report separates missed boundaries, extra
boundaries and same-source jumps. A perfect edit requires every frame and
every boundary to agree with the plan.

The 12 edits reuse six short recordings. Results characterize these hard
cuts and compression settings. They cannot establish accuracy on other
projects, transitions, crops or speed changes. The proxy changes both
resolution and compression, so their individual effects cannot be separated.
The seed fixes edit decisions. Encoders and browser decoders can produce
slightly different pixels and scores across runs or machines.

## First comparison

The new contrast-based check was fixed before testing these recordings.
We ran both builds against the same set of normalized files using Chrome
159.0.8154.113 on Windows. Each row covers 3,343 frames in 12 edits.

| Build and input | Correct | Unlinked | Wrong | Cut positions | Correct on both sides | Extra cuts |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 0.1, normal | 2,853 | 490 | 0 | 84 / 84 | 57 | 0 |
| 0.2, normal | 2,853 | 490 | 0 | 84 / 84 | 57 | 0 |
| 0.1, proxy | 1,946 | 1,397 | 0 | 83 / 84 | 26 | 2 |
| 0.2, proxy | 2,254 | 1,089 | 0 | 83 / 84 | 35 | 2 |

The proxy check linked another 308 frames at the exact offset. The gain
came from the turbines (191), the candle (65) and the station (52).
All 534 proxy frames of the clock remained unresolved. Even at full size,
432 of those frames needed review. Repeating motion can provide strong
evidence for several different positions.

**None of the 12 edits was fully automatic at either quality.** The
absence of wrong links in this set does not guarantee that an accepted
match is correct. Compare the sources at several points in each shot.

## Recheck after the long-edit experiment

These six recordings were new to the matcher in the first comparison.
We later reused them for [longer edits](long-edit.md), so the following
results measure regressions on familiar material. Both builds saw the
same 24 MP4 edits in offline Chrome on Windows.

| Build and input | Correct | Unlinked | Wrong | Exact shots / 96 | Segments to review |
| --- | ---: | ---: | ---: | ---: | ---: |
| 0.3, normal | 2,853 | 490 | 0 | 78 | 18 |
| 0.4, normal | 2,785 | 558 | 0 | 76 | 20 |
| 0.3, proxy | 2,254 | 1,089 | 0 | 57 | 39 |
| 0.4, proxy | 2,063 | 1,280 | 0 | 53 | 43 |

The wider timing checks left 68 more normal frames and 191 more proxy
frames for review. In both builds, normal exports kept all 84 boundaries,
and proxies kept 83 with two extra cuts. Every edit still required review.
