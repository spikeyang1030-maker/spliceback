# How SpliceBack finds a cut

At normal speed and a shared constant frame rate, an uninterrupted shot
has one source and one integer offset. If frame 42 of an export shows
frame 82 of a take, the offset is +40. Frame 93 should then show frame
133 of that take. A switch to another take or a jump in the same take
changes this relationship. All ranges include the first frame and exclude
the last. The example covers export frames `[42, 94)` and source frames
`[82, 134)`.

## Finding candidates

1. The worker checks every presentation timestamp against a fixed-rate
   grid. Short WebM clips may fit several grids after millisecond rounding.
   All files must share a compatible rate. For each frame it draws a
   192 × 108 image and averages 12 × 12 cells into a 16 × 9 RGB thumbnail.
   [The frame index](../src/core/frame-index.ts) averages each thumbnail
   into a 4 × 3 grid of RGB cells. Two balanced k-d trees index the source
   frames. One covers the full image. The other uses just the upper two
   thirds to tolerate lower captions.
2. Every second export frame probes up to four leaves of at most 24 entries
   per tree. Each tree proposes up to eight neighbours. The matcher checks
   those candidates at the original 16 × 9 resolution. The search budget
   stays fixed as the source collection grows, at the cost of potentially
   missing a neighbour.
3. Each surviving hit votes for a source and offset. The weight is
   `1 / (1 + error)`. Votes for the same placement accumulate across frames.
   Each 12-frame block includes six extra frames of evidence on each side.
   The eight strongest overall placements compete with the two leaders of
   each probe in this window and up to four continuations from the preceding
   block. A shot that begins on the final odd frame can therefore use the
   following block's first probe.

## Placing a cut

[The matcher](../src/core/match.ts) checks **every** frame in the block
against its shortlisted placements. A Viterbi pass selects the best sequence
of placements and gaps. Gaps earn zero. Starting and ending a placement each
cost 1.2 units, while a perfect frame earns one unit. A one- or two-frame
insert therefore cannot support a separate match. Noisier inserts need more
frames. Strongly disagreeing frames and out-of-range offsets are excluded.
Cut points can land on odd frames and inside a block.

The error for one cell is its mean absolute RGB difference. Above 20 levels
each extra level contributes 0.05, limiting the influence of small logos or
titles. The frame error is the mean over all 144 cells. The ordinary error
limit is 8. Low-contrast images get a tighter limit. When every channel's
standard deviation is at most 4, only a gap is allowed.

For error `e`, frame limit `L` and best active error `b` capped at `L`,
the frame earns `1 - e/L - (e-b)/(1+e)`. The last term helps distinguish
nearby offsets in clean, slowly moving footage. An error greater than
`1.5 L` rules out a placement immediately.

## Reading the result

After backtracking, the matcher checks each whole interval again, including
the adjacent offsets and up to twelve leading alternatives. Every offered
interval must fit the source. If adjacent matches now play consecutive
frames of one source, they form a single shot. The merged score is weighted
by duration and an alternative must cover both parts at the same offset.
Similarity is `1 - mean error / 32`. Use it
to compare visual fits. It has no probability interpretation.

| Result | Meaning |
| --- | --- |
| Matched | One placement won and explains the timing better than holding its middle frame. |
| Ambiguous | Several placements fit almost equally well, or holding a single frame explains the shot just as well. A still can have only one legal full-length candidate and still be ambiguous. |
| Missing | No placement earned sufficient support. Black frames and unseen footage can produce gaps. |

The near-tie margin is `0.01 + 0.02 × best error`. For different files or
non-overlapping intervals, the matcher allows an extra 0.35 levels for
individual encodes of the same footage. Only matched segments receive an
automatic selection.

There are two further checks for near ties in overlapping parts of the same
file. When both videos have the same dimensions, the decoder uses a signed
byte per cell for the change in mean brightness
since the previous frame, clipped to ±2 levels and multiplied by 32 before
rounding. For intervals of at least 24 frames, the matcher compares the
cosine similarity of these changes, skipping the cut itself. It accepts the
visual leader only when its motion score is at least 0.20 and beats every
tied neighbour by 0.06 or more. This check cannot switch files, select a
different winner or override the still-frame test. The thresholds are
heuristics. [The field test](field.md) includes a low-motion coastline.

When dimensions differ, compression can displace apparent brightness
changes by a frame. The [proxy check](detail.md) instead compares changes
in local contrast across halves of each cell. It tests neighboring offsets
and rejects timing that is contradicted by a short part of the shot.
Cross-file ties, stills and nearby same-file jumps stay open.

Review repeated patterns, slow movement and duplicate
takes before [exporting](export.md). A cropped, heavily graded or overlaid
shot may lose its neighbours. Dissolves, retiming, reverse playback and
mixed frame rates fall outside this model.

## Reproducing the workload

Run the optional benchmark from the repository root with Node 24.

```sh
SPLICEBACK_BENCH=1 node --experimental-strip-types --test tests/match.test.ts
```

In PowerShell set `$env:SPLICEBACK_BENCH = "1"` first and run
`node --experimental-strip-types --test tests/match.test.ts`.

[The test](../tests/match.test.ts) generates 102,000 source thumbnails across
six takes and assembles 18,000 reference frames in 60 shots. It times three
complete runs, rebuilding both trees each time, and checks all 60 shots down
to the source frame. On an AMD Ryzen 7 9800X3D with Node 24.24.0, one run
of the suite recorded 631, 705 and 685 ms, about 26,300 reference frames
per second at the median. This measures synthetic thumbnail matching only.
File access, video decoding, thumbnail creation and UI work are excluded.
