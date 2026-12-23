# Test with live-action footage

This optional test runs the built HTML file in an offline Chrome context.
It compares the exported OpenTimelineIO edit with a known five-shot cut.
The recordings, Python tools and downloads are separate from the app.
Opening SpliceBack or building the app does not fetch these videos.

## Downloads and rights

Running [build.py](../scripts/field/build.py) with an empty cache downloads
**13,877,358 bytes** in three WebM files from Wikimedia Commons. Each file
page lists the [CC0 1.0 Universal public domain dedication](https://creativecommons.org/publicdomain/zero/1.0/).

| Recording and rights statement | Creator | Download | Bytes |
| --- | --- | --- | ---: |
| [Canada goose family](https://commons.wikimedia.org/wiki/File:Canada_goose_family.webm) | Packer1028 | [WebM](https://upload.wikimedia.org/wikipedia/commons/7/79/Canada_goose_family.webm) | 2,896,005 |
| [Ocean in Sommaroy](https://commons.wikimedia.org/wiki/File:Ocean_in_Sommaroy.webm) | Netha Hussain | [WebM](https://upload.wikimedia.org/wikipedia/commons/5/5d/Ocean_in_Sommaroy.webm) | 2,928,602 |
| [Pileated Woodpecker](https://commons.wikimedia.org/wiki/File:Pileated_Woodpecker.webm) | E1754 | [WebM](https://upload.wikimedia.org/wikipedia/commons/4/45/Pileated_Woodpecker.webm) | 8,052,751 |

The script checks the byte count and SHA-256 digest of each original before
decoding. It keeps the three originals, six MP4s and four test plans in
`.cache/field/`, which Git ignores. Allow about 18 MB for these files.
A rerun reuses the WebMs and replaces the generated MP4s and JSON files.

## Run from the repository root

Use Node.js 24 or newer, a local installation of Google Chrome and a
Python virtual environment. The fixture generator was tested with Python
3.14.5. The Python packages are only needed to generate test media.

```sh
npm ci
npm run build
python -m pip install av==19.1.0 Pillow==13.0.0
python scripts/field/build.py
npm run test:field
```

For an offline rebuild after the first download, use
`python scripts/field/build.py --offline`. This fails if an original is
absent or its checksum differs. To repeat just the browser checks, run
`npm run test:field` with the existing build and fixtures.

## What the four cases test

The script samples six seconds of each recording starting one second in.
It uses the first frame at or after each sample time to produce 144 silent
frames per source at 640 × 360 and 24 fps. It decodes these H.264 clips,
takes the ranges in the [edit plan](../scripts/field/manifest.json) and
encodes a 240-frame reference. Frame numbers start at zero. Each range
includes its first frame and excludes its end.

| Case | Change | What to check |
| --- | --- | --- |
| `manifest` | Re-encode the five shots at CRF 24. Reuse two sources, showing the later geese segment first. | Distinguish camera motion, a moving bird against textured bark and a nearly still shoreline. Recover cuts at frames 43, 89, 143 and 190. |
| `captioned` | Add lower captions during `[25, 71)`, `[97, 135)` and `[171, 218)`. | Preserve source offsets under the captions and locate both cuts crossed by a caption. |
| `proxy` | Reduce the reference to 426 × 240 at CRF 32. | Find the same shots after downscaling and heavier compression. |
| `missing` | Leave `ocean.mp4` out of the source list. | Use the matching interval of the reference for `[89, 143)` and mark those 54 frames missing. Keep neighboring shots linked. |

The [browser check](../scripts/verify_field.mjs) supplies only the media to
the app. It reads the expected cuts separately, checks each exported clip's
duration, status, filename and starting frame. For the low-resolution
shoreline it also accepts an explicit review request with the correct
fallback interval and the true placement among the options.
The frame counts include correct fallbacks. An incorrectly linked frame is
one marked as matched with a different source or offset from the plan.

## Observed behavior in 0.1.0

On Windows with Chrome 159.0.8154.113, the standard and captioned edits
recovered all 240 frames each. The proxy linked 186 frames and marked the
54-frame coastline for review. The correct offset was offered. Omitting
the sea footage linked the other 186 frames and used the finished video
for exactly the 54 missing frames.

Version 0.2 added a [local contrast check](detail.md). On the same machine
it also resolved the 54-frame proxy shoreline. The other three results
were unchanged.

## Randomized cuts

After building the fixtures above, run the following commands.

```sh
python scripts/field/random_edits.py
node scripts/verify_random.mjs
```

The [generator](../scripts/field/random_edits.py) uses seed 432079 by
default. Supply `--seed 42` to try another sequence. It constructs 16 edits
of eight shots each, including two same-source jumps per edit. It encodes
each plan at both 640 × 360 CRF 24 and 426 × 240 CRF 32. The [browser
test](../scripts/verify_random.mjs) opens the offline app, gives it only
the videos, downloads 32 OTIO files and scores each frame against the
plan. A local report is saved to `.cache/random/results.json`.

| Output | Exact source and frame | Left for review | Wrong link | Cut positions found | Whole edits correct |
| --- | ---: | ---: | ---: | ---: | ---: |
| 640 × 360, 0.1 and 0.2 | 4,489 | 10 | 0 | 112 / 112 | 15 / 16 |
| 640 × 360, 0.4 | 4,458 | 41 | 0 | 112 / 112 | 14 / 16 |
| 426 × 240, 0.1 | 3,090 | 1,409 | 0 | 110 / 112 | 0 / 16 |
| 426 × 240, 0.2 | 4,298 | 201 | 0 | 110 / 112 | 12 / 16 |
| 426 × 240, 0.4 | 4,245 | 254 | 0 | 110 / 112 | 10 / 16 |

The seed fixes the edit decisions. Encoders and browser decoders may
produce slightly different pixels and scores across machines.
Each row covers the same 4,499 frames. A cut position can be detected
even if the material on one side is unresolved. No run introduced
extra cuts. A perfect edit requires every frame and every cut to agree.

These are regression fixtures built from just three takes. We used this
seed during development. In particular, two compressed shots of the water
were initially linked one frame early. Requiring manual review for tied
offsets across different resolutions removed those 108 wrong links at
the cost of more abstentions. The results do not estimate accuracy on
arbitrary projects. Test your own footage and inspect each match.
The [six-recording experiment](validation.md) uses different material and
reports how often the revised algorithm still needed manual review.
