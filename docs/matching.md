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
   per tree. Each tree normally proposes eight neighbours. If all eight
   share the best distance, keep up to 24 tied frames for the 16 × 9 RGB
   check. Otherwise the ninth file could be the correct take or even an
   unseen duplicate. Larger ties fall back to eight frames with a warning
   inside the matcher. A shot supported only by truncated votes stays
   open for review. A saturated upper tree alone cannot veto evidence
   from the full image. The fixed leaf budget can still miss candidates.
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

The still-frame margin is `0.01 + 0.02 × best error`. For a near tie
between different files or disjoint intervals, the matcher adds 0.35
levels to that margin. For overlapping intervals it adds the smaller of
0.35 and `0.08 × best error`. Only matched segments get an automatic
selection.

In the [three-minute test](long-edit.md), changes in average brightness
sometimes favoured the wrong frame even at identical resolutions. The
[timing check](detail.md) now examines changes in local contrast at
both full and reduced resolutions. When a short window disagrees with
the overall result, or another cycle competes with the local peak, the
shot stays open for review. This also removes the previous 144-byte
brightness-change array per frame, saving 17.28 MB of stored signatures
at 120,000 frames. The thresholds are heuristics.

Review repeated patterns, slow movement and duplicate
takes before [exporting](export.md). A cropped, heavily graded or overlaid
shot may lose its neighbours. Dissolves, retiming, reverse playback and
mixed frame rates fall outside this model.

## A skip or repeat inside one take

The [jump pass](../src/core/jumps.ts) looks for a change in offset even
when the average color barely moves. It runs on equal-sized frames only.
A change of resolution can move the apparent boundary by several frames.
It groups adjacent intervals whose leading offsets are within 14 frames
of the first and which point to one file. Gaps, ties across files and
overflow-only intervals interrupt the search.

1. For groups of at least 24 frames, search the 29 offsets around the
   first in point. Compare the [packed contrast changes](detail.md) of
   adjacent frames using `2 dot(a,b) / (|a|² + |b|² + 32)`. Ignore the
   first change, which may cross into the group from another take.
   Staying earns that score. Switching costs 0.5 and skips the comparison
   at the join. The best and second-best predecessors suffice. Each state
   stores one byte per frame for backtracking, up to 3.48 MB at the
   120,000-frame input limit.
2. Require at least one point of improvement over both zero and the best
   constant offset. Reject paths averaging fewer than eight frames per
   interval. Search up to six frames around each proposed cut, bounded
   by the source ends and midpoints between cuts. Each original boundary
   needs its own counterpart within six frames.
3. At a jump, sum the source changes between the two source frames.
   A repeat predicts zero change. A backwards step negates the sum.
   Clamp each component to the sampler's range. Quantization and clipping
   make this an approximation. Compare each boundary on the same window,
   now using `1 − |a-b|² / (|a|² + |b|² + 32)` so matching quiet frames
   can support a repeat.
4. Linking needs a crossing score of at least 0.2 and a lead over the
   runner-up of at least 0.1 and half the crossing residual. Each piece
   needs at least three frames, mean internal agreement of 0.35, and
   a separate check at both ends. Hold neighboring frames fixed and
   test replacing the first or last frame by one up to 14 frames away.
   Compare the sum of the scores for the changes on either side, using
   just one change at the group limits. A rival leading by more than
   0.1 vetoes the placement. If the end change has less than 65% of the
   mean agreement, require the chosen frame to lead by at least 0.05.
5. Recheck the RGB evidence on the new interval. Only a placement that
   also wins that review (including its local timing check) can link.
   Uncertain intervals retain the finished video.

These thresholds are empirical. A very short insert can fall entirely
between two strong runs. See [the paired jump tests](jumps.md) for
exact-frame scores and misses.

## Ordering suggestions for manual review

When a wave breaks or a turbine turns, two frames may look almost the same.
Comparing how contrast changes across the entire shot can tell them apart.
This pass runs **after** all automatic decisions. It can change which
frame you see first in the review dialog. It cannot link a shot, move a cut
or replace the fallback in an export.

For an unresolved interval of at least six frames, the tied RGB choices
must point to a single file. We skip intervals supported only by truncated
votes. Starting from the best RGB placement, we search a window of up to
1,024 possible starts, shifting it inside the usable source range at either
end. Its size is capped at 8,000,000 divided by the total ambiguous frame
count, rounded down. We also check all original tied positions.

We rank the starts by [motion agreement](detail.md), ignoring the first
change across a possible cut. The best eight with cosine similarity at
least 0.10 get a second check against the RGB data for the entire interval.
The usual frame and interval limits apply. Average error must also stay
within the independent-interval margin of the RGB leader. Up to four
survivors appear first. All earlier suggestions remain available, with
duplicates removed. Percentages still measure visual similarity.

This looser search is only a way of choosing what to inspect first.
Even a strong peak can conceal a jump at the very end of the interval.
Scrub across both ends before accepting a suggestion.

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
