import { GRID_H, GRID_W } from "./types.ts";

export const DETAIL_STRIDE = GRID_W * GRID_H;
export const DETAIL_RADIUS = 14;
const REPEAT_RADIUS = 64;
const MIN_LEAD = 0.04;
const CELL = 12;
const WIDTH = GRID_W * CELL;
const WINDOW = 10;

function luma(rgba: Uint8ClampedArray, p: number): number {
  return (77 * rgba[p] + 150 * rgba[p + 1] + 29 * rgba[p + 2] + 128) >> 8;
}

// Each half contains 72 pixels. Quantize a change in mean contrast in
// half-level steps. Both signed components fit in a single byte per cell.
function quantize(change: number): number {
  return Math.max(-7, Math.min(7, Math.round(change / 36))) + 7;
}

/** One sampler per file, used in display order on the 192 × 108 canvas. */
export class DetailSampler {
  private readonly horizontal = new Int16Array(DETAIL_STRIDE);
  private readonly vertical = new Int16Array(DETAIL_STRIDE);

  /** Write one signature starting at a byte offset within the current page. */
  sample(rgba: Uint8ClampedArray, output: Uint8Array, offset: number): void {
    if (rgba.length !== WIDTH * GRID_H * CELL * 4 || !Number.isInteger(offset) ||
        offset < 0 || offset + DETAIL_STRIDE > output.length) {
      throw new RangeError("Invalid detail sample size or offset");
    }
    for (let cell = 0; cell < DETAIL_STRIDE; cell++) {
      const row = Math.floor(cell / GRID_W);
      let p = (row * WIDTH + cell % GRID_W) * CELL * 4;
      let h = 0, v = 0;
      for (let y = 0; y < CELL; y++, p += WIDTH * 4) {
        let left = 0, right = 0;
        for (let x = 0; x < CELL / 2; x++) {
          left += luma(rgba, p + x * 4);
          right += luma(rgba, p + (x + CELL / 2) * 4);
        }
        h += left - right;
        v += y < CELL / 2 ? left + right : -left - right;
      }
      output[offset + cell] = quantize(h - this.horizontal[cell]) |
        (quantize(v - this.vertical[cell]) << 4);
      this.horizontal[cell] = h;
      this.vertical[cell] = v;
    }
  }
}

// A packed dot product lies in [-98, 98]. The diagonal gives the energy
// of either cell. The lookup table is shared by every timing check.
const dot = new Int8Array(256 * 256);
for (let i = 0; i < dot.length; i++) {
  const a = i & 255, b = i >> 8;
  dot[i] = ((a & 15) - 7) * ((b & 15) - 7) + ((a >> 4) - 7) * ((b >> 4) - 7);
}

/** Normalized agreement for a single change. During the offset search
 * quiet frames supply little evidence. At a cut two quiet frames can
 * support a repeat, so score them by their normalized residual instead. */
export function stepAgreement(ref: Uint8Array, src: Uint8Array, t: number, u: number,
                              includeQuiet = false): number {
  let power = 0, cross = 0;
  for (let k = 0; k < DETAIL_STRIDE; k++) {
    const a = ref[t * DETAIL_STRIDE + k], b = src[u * DETAIL_STRIDE + k];
    power += dot[a * 257] + dot[b * 257];
    cross += dot[(a << 8) | b];
  }
  return (2 * cross + (includeQuiet ? 32 : 0)) / (power + 32);
}

function cosine(aa: number, bb: number, ab: number): number {
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}

/** Accumulate whole-shot agreement and the best competing score per window. */
export function agreement(ref: Uint8Array, src: Uint8Array, start: number, count: number,
                   pos: number, windows?: Float32Array): number {
  let aa = 0, bb = 0, ab = 0;
  let localA = 0, localB = 0, localAB = 0;
  const ring = windows && new Int32Array(3 * WINDOW);
  let frames = 0;
  // Delta zero depends on the shot before the cut. Also exclude the first
  // file delta when testing a nearby lag that starts before the source.
  for (let t = 1; t < count; t++) {
    const i = (start + t) * DETAIL_STRIDE;
    const j = (pos + t) * DETAIL_STRIDE;
    if (j <= 0 || j >= src.length) continue;
    let a = 0, b = 0, c = 0;
    for (let k = 0; k < DETAIL_STRIDE; k++) {
      const u = ref[i + k], v = src[j + k];
      a += dot[u * 257];
      b += dot[v * 257];
      c += dot[(u << 8) | v];
    }
    aa += a;
    bb += b;
    ab += c;
    frames++;
    if (!windows || !ring) continue;
    const slot = (t % WINDOW) * 3;
    localA += a - ring[slot];
    localB += b - ring[slot + 1];
    localAB += c - ring[slot + 2];
    ring[slot] = a;
    ring[slot + 1] = b;
    ring[slot + 2] = c;
    if (frames >= WINDOW) {
      const score = cosine(localA, localB, localAB);
      windows[t - WINDOW] = Math.max(windows[t - WINDOW], score);
    }
  }
  // A partial competitor can flag a local conflict but cannot win the shot.
  return frames === count - 1 ? cosine(aa, bb, ab) : -1;
}

export function windowAgreement(ref: Uint8Array, src: Uint8Array, start:number,
                                count:number, winner:number, windows?:Float32Array): boolean {
  if (!windows) {
    windows = new Float32Array(count - WINDOW).fill(-1);
    for (let d = -DETAIL_RADIUS; d <= DETAIL_RADIUS; d++) {
      agreement(ref,src,start,count,winner+d,windows);
    }
  }
  const check = new Float32Array(count - WINDOW).fill(-1);
  agreement(ref, src, start, count, winner, check);
  for (let i = 0; i < check.length; i++) {
    if (windows[i] - check[i] > 0.08) return false;
  }
  return true;
}

/**
 * Break a local timing tie within one moving shot. Supply absolute
 * source in-points in RGB rank order. The caller checks source identity,
 * the still-frame baseline and nearby same-source cuts before promotion.
 */
export function refineTiming(ref: Uint8Array, src: Uint8Array, start: number, end: number,
                             positions: number[]): number | null {
  const count = end - start;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || count < 16 ||
      ref.length % DETAIL_STRIDE || src.length % DETAIL_STRIDE || end * DETAIL_STRIDE > ref.length) {
    return null;
  }
  const trials = new Set(positions);
  if (trials.size < 2 || positions.some(pos => !Number.isInteger(pos) || pos < 0 ||
      (pos + count) * DETAIL_STRIDE > src.length || Math.abs(pos - positions[0]) > DETAIL_RADIUS)) {
    return null;
  }
  for (let d = -DETAIL_RADIUS; d <= DETAIL_RADIUS; d++) trials.add(positions[0] + d);

  const windows = new Float32Array(count - WINDOW).fill(-1);
  let best = -1, runner = -1, winner = -1;
  for (const pos of trials) {
    const score = agreement(ref, src, start, count, pos, windows);
    if (score > best) {
      runner = best;
      best = score;
      winner = pos;
    } else if (score > runner) runner = score;
  }
  if (best < 0.25 || best - runner < MIN_LEAD || !positions.includes(winner)) return null;

  // A long stretch can dominate the aggregate even across a missed jump.
  // Check each window again against the proposed in-point.
  if (!windowAgreement(ref,src,start,count,winner,windows)) return null;
  // Repeated motion can have a convincing local peak a whole cycle away.
  // Distant occurrences can veto the match, never become a new selection.
  const last = Math.min(src.length / DETAIL_STRIDE - count, winner + REPEAT_RADIUS);
  for (let pos = Math.max(0, winner - REPEAT_RADIUS); pos <= last; pos++) {
    if (!trials.has(pos) && best - agreement(ref, src, start, count, pos) < MIN_LEAD) return null;
  }
  return winner;
}

/** Rank places to inspect, never authorize a placement. An RGB vote often
 * lands a few frames beside the true in-point. Include nearby frames even
 * when none of them got a vote. Bound the work independently of file size. */
export function motionSuggestions(ref: Uint8Array, src: Uint8Array, start: number, end: number,
                                  positions: number[], span: number): number[] {
  const count = end - start;
  const last = src.length / DETAIL_STRIDE - count;
  if (count < 6 || !positions.length || last < 1 ||
      start < 0 || end * DETAIL_STRIDE > ref.length) return [];
  // Keep the original order on a tie. Include all RGB competitors even
  // outside the search window so separated occurrences can compete.
  const trials = new Set(positions);
  const first = Math.max(0, Math.min(last - span + 1, positions[0] - Math.floor(span / 2)));
  for (let i = first; i <= last && i < first + span; i++) trials.add(i);
  return Array.from(trials, pos => ({pos, value:agreement(ref, src, start, count, pos)}))
    .filter(x => x.value >= 0.1)
    .sort((a,b) => b.value - a.value)
    .slice(0, 8)
    .map(x => x.pos);
}
