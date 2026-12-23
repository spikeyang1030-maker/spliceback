# Checking the timing of a compressed edit

A proxy can make two nearby source frames look equally plausible. Think of
a thin wave moving across a dark shoreline. Light entering one side of a
thumbnail cell can cancel light leaving the other side. The mean color
barely changes, but the contrast between the two sides moves with the wave.

[DetailSampler](../src/core/detail.ts) tracks that contrast to help resolve
a tie between overlapping parts of a single take. The check assumes equal,
constant frame rates and normal playback speed. It can select a different
in-point from the RGB leader or leave the shot open for review.

## What the sampler saves

The decoder passes a 192 × 108 RGBA frame to one sampler per file in
display order. Each of the 16 × 9 cells covers 12 × 12 pixels.

1. Convert each pixel to a brightness estimate using
   `(77R + 150G + 29B + 128) >> 8`.
2. Within each cell, subtract the right half's mean from the left half's
   mean. Repeat vertically, subtracting the bottom from the top.
3. Take the change in each contrast since the previous frame. Double it,
   round to the nearest integer and clip it to the range −7 through 7.
4. Add seven to each component and store them together in one byte.
   Horizontal change occupies the low four bits. A stationary cell gives
   `0x77`.

That costs 144 bytes per frame, or 17.28 MB of packed data at
120,000 frames. This figure excludes temporary buffers and the 432-byte
RGB signatures. Each sampler keeps 576 bytes of previous
contrast sums. A 64 KiB lookup table shared within the worker gives the
dot product of any two packed cells.

## When to trust a new in-point

The [timeline matcher](../src/core/match.ts) supplies the tied source
in-points in RGB rank order. The check works at both original and reduced
resolution. All candidates must come from a single source file and the
shot must pass the still-frame test. Adjacent shots need a separate check. If a neighboring
candidate in the same file has an offset within 14 frames of a tied
candidate, leave the tie open. Here an offset is the source in-point minus
the reference start. A high score inside a shot cannot establish the exact
boundary of a small jump cut.

`refineTiming` checks intervals of at least 16 frames. Positions are
absolute frame numbers in the source. Every candidate must fit the whole
interval and be within 14 frames of the RGB leader. The check skips the first frame's
change because it can depend on the preceding shot.

- Compare the two sequences of packed contrast changes by cosine similarity.
  Also test offsets up to 14 frames either side of the RGB leader. These
  extra comparisons can expose an unreliable lead. Only an original tied
  candidate can win.
- Require a score of at least 0.25 and a lead of at least 0.04 over the
  runner-up. Static signatures have zero agreement.
- Slide a window over ten consecutive frame changes at a time. If another
  offset beats the proposed winner by more than 0.08 in any window, leave
  the tie open. Even a lag that runs past the file boundary can flag a
  conflict where ten changes are available.
- Check full-length positions up to 64 frames on either side of the
  proposed winner. If another occurrence is within 0.04 of the best
  score or beats it, leave the shot open. A distant peak can reject
  the timing but cannot take over the match. This wider check only runs
  after all the local checks pass.

A local conflict can indicate a missed cut inside a longer shot. The check
does not split or move cuts. Very small jumps, repeating patterns and
compression artifacts can still defeat it. The thresholds are heuristics.
Review questionable matches before [export](export.md).

## Run the focused tests

From the repository root with Node.js 24 or later, run

```sh
node --experimental-strip-types --test tests/detail.test.ts
```

The [tests](../tests/detail.test.ts) cover packing, placement at both ends
of a source, a noisy strip, ambiguous repeats and local conflicts. The
[optional field test](field.md) exercises a re-encoded shoreline at two
resolutions.
