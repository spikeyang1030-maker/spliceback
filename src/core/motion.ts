import { GRID_H, GRID_W, type Candidate, type Track } from "./types.ts";

interface Fit { candidate: Candidate; track: Track }

// A slowly moving shot can have several near-identical adjacent frames.
// The small brightness changes between frames offer a second timing signal.
function agreement(a: Int8Array, b: Int8Array, start: number, offset: number, length: number) {
  const cells = GRID_H * GRID_W;
  // Omit the cut itself. Its delta would depend on the preceding shot.
  let i = (start + 1) * cells, j = (offset + 1) * cells;
  const stop = (start + length) * cells;
  let aa = 0, bb = 0, ab = 0;
  for (; i < stop; i++, j++) {
    aa += a[i] * a[i];
    bb += b[j] * b[j];
    ab += a[i] * b[j];
  }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}

export function confirmsTiming(reference: Track, start: number, end: number, tied: Fit[]): boolean {
  const length = end - start;
  const top = tied[0];
  if (length < 24 || !reference.motion || !top.track.motion || tied.length < 2) return false;
  // Resizing and heavy proxy compression can shift small changes by a
  // frame. Motion alone is insufficient evidence across different grids.
  if (reference.width !== top.track.width || reference.height !== top.track.height) return false;
  const pos = top.candidate.sourceStart;
  // Never use this signal to select between two files or disjoint occurrences.
  if (tied.some(r => r.track !== top.track || Math.abs(r.candidate.sourceStart - pos) >= length)) return false;
  const score = agreement(reference.motion, top.track.motion, start, pos, length);
  if (score < 0.20) return false;
  for (const other of tied.slice(1)) {
    const next = agreement(reference.motion, top.track.motion, start, other.candidate.sourceStart, length);
    if (score - next < 0.06) return false;
  }
  return true;
}
