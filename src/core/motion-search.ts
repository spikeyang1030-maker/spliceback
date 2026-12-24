import { cropWidth, isPortrait, isWide } from "./portrait-geometry.ts";
import type { Edit, Segment } from "./types.ts";

/** One result per reference frame. sourceStart is that frame's position in the take. */
export interface MotionPick {
  sourceId: string;
  sourceStart: number;
  x: number;
}

export const MOTION_ROWS = 18;
// Shared sampling grid. At both supported resolutions the full width and
// full-height crop scale by the same factor (1280/404 and 1920/606).
export const MOTION_WIDTH = 1280;
export const MOTION_CROP = cropWidth(720);
const MAX_BYTES = 48 * 1024 * 1024;
export const MIN_RUN = 16;

// A sharp jump can hide a cut between two recordings with the same
// background. A strong prefix must not vouch for the following frames.
export function cropJump(left:number, right:number, width = MOTION_CROP) {
  return Math.abs(right-left) > width / 8;
}
const TRAVEL = MOTION_WIDTH - MOTION_CROP;
// Ignore four columns on each side where resampling can change edge pixels.
const MARGIN = 4;
const AREA = MOTION_ROWS * (MOTION_CROP - 2 * MARGIN);

/** Cheap preflight for an existing edit. Decoding must still verify the media. */
export function motionIssue(edit: Edit): "MOTION_LIMIT" | "MOTION_FORMAT" | null {
  const {reference, sources} = edit;
  const {width, height, fps} = reference;
  if (!edit.portrait || !isPortrait(width, height) || ![360, 720, 1080].includes(width) ||
      (fps !== 24 && fps !== 30) || !sources.length ||
      sources.some(s => !isWide(s.width, s.height) || ![1280, 1920].includes(s.width) ||
        s.width !== sources[0].width || s.fps !== fps)) return "MOTION_FORMAT";
  const frames = sources.reduce((sum, s) => sum + s.frameCount, 0);
  const bytes = MOTION_ROWS * (reference.frameCount * MOTION_CROP + frames * MOTION_WIDTH);
  return reference.frameCount > 30 * fps || bytes > MAX_BYTES ? "MOTION_LIMIT" : null;
}

// Each frame holds 18 horizontal profiles on the common grid.
type Frame = Uint8Array;
type Takes = ReadonlyMap<string, Frame[]>;
interface Seed {
  sourceId: string;
  offset: number;
  support: number;
  frames: Frame[];
}

/** Short fixed-crop fragments can agree on timing even when their x positions differ. */
function collectSeeds(segments: Segment[], takes: Takes, skip: Uint8Array) {
  const seeds: Seed[] = [];
  for (const {start, end, status, match, alternatives} of segments) {
    const hint = match ?? alternatives[0];
    if (status === "kept" || hint?.manual || hint?.cropPath) {
      skip.fill(1, start, end);
      continue;
    }
    if (!hint) continue;
    const {sourceId, sourceStart} = hint;
    const frames = takes.get(sourceId);
    if (!frames) throw new Error("DATA");
    const offset = sourceStart - start;
    const seed = seeds.find(s => s.sourceId === sourceId && s.offset === offset);
    if (seed) seed.support += end - start;
    else seeds.push({sourceId, offset, support: end - start, frames});
  }
  return seeds.filter(s => s.support >= MIN_RUN).sort((a,b) => b.support - a.support);
}

function difference(ref: Frame, src: Frame, x: number, step = 1, limit = Infinity) {
  let sum = 0;
  for (let y = 0; y < MOTION_ROWS; y++) {
    const r = y * MOTION_CROP, s = y * MOTION_WIDTH + x;
    for (let c = MARGIN; c < MOTION_CROP - MARGIN; c += step) sum += Math.abs(ref[r+c] - src[s+c]);
    if (sum >= limit) break;
  }
  return sum;
}

// Scan sparse samples every four pixels, then search the winning neighborhood
// at full resolution. Both passes include the leftmost and rightmost crops.
function locate(ref: Frame, src: Frame) {
  let lowest = Infinity, peak = 0;
  for (let x = 0; x <= TRAVEL; x += 4) {
    let sum = 0;
    for (let y = 1; y < MOTION_ROWS; y += 2) {
      const r = y * MOTION_CROP, s = y * MOTION_WIDTH + x;
      for (let c = 8; c < MOTION_CROP - 2; c += 16) sum += Math.abs(ref[r+c] - src[s+c]);
      if (sum >= lowest) break;
    }
    if (sum < lowest) { lowest = sum; peak = x; }
  }
  let error = Infinity, best = 0;
  for (let x = Math.max(0, peak - 4); x <= Math.min(TRAVEL, peak + 4); x++) {
    const sum = difference(ref, src, x, 1, error);
    if (sum < error) { error = sum; best = x; }
  }
  return {error, x: best};
}

/** Compare 13 evenly spaced frames at every possible in-point. Keep the
 * original first-pass timing and the four closest fits across the whole take. */
function candidateStarts(ref: Frame[], src: Frame[], path: number[], initial: number) {
  const scores = new Float64Array(src.length - ref.length + 1);
  for (let t = 0; t <= 12; t++) {
    const i = Math.floor(t * (ref.length - 1) / 12);
    for (let start = 0; start < scores.length; start++) {
      let sum = 0;
      const view = ref[i], frame = src[start+i];
      for (let y = 1; y < MOTION_ROWS; y += 2) {
        const r = y * MOTION_CROP, s = y * MOTION_WIDTH + path[i];
        for (let c = MARGIN; c < MOTION_CROP - MARGIN; c += 12) sum += Math.abs(view[r+c] - frame[s+c]);
      }
      scores[start] += sum;
    }
  }
  const top = Array.from(scores.keys()).sort((a,b) => scores[a] - scores[b]).slice(0, 4);
  return new Set([initial, ...top]);
}

function fixedPathCost(ref: Frame[], src: Frame[], path: number[], start: number) {
  let luma = 0, gradient = 0;
  for (let i = 0; i < ref.length; i++) {
    const view = ref[i], frame = src[start+i];
    for (let y = 0; y < MOTION_ROWS; y++) {
      const r = y * MOTION_CROP, s = y * MOTION_WIDTH + path[i];
      for (let c = MARGIN; c < MOTION_CROP - MARGIN; c++) {
        const delta = frame[s+c] - view[r+c];
        luma += Math.abs(delta);
        if (y > 0) gradient += Math.abs(delta - (frame[s+c-MOTION_WIDTH] - view[r+c-MOTION_CROP]));
      }
    }
  }
  return {luma, gradient};
}

/** Holding the crop fixed, the chosen time must win on both brightness
 * and vertical gradients, including against one-frame shifts of each rival. */
function uniqueTiming(ref: Frame[], src: Frame[], path: number[], start: number) {
  const rivals = new Set<number>();
  for (const entry of candidateStarts(ref, src, path, start)) {
    for (let k = entry - 1; k <= entry + 1; k++) {
      if (k !== start && k >= 0 && k + ref.length <= src.length) rivals.add(k);
    }
  }
  const chosen = fixedPathCost(ref, src, path, start);
  for (const k of rivals) {
    const other = fixedPathCost(ref, src, path, k);
    if (other.luma <= chosen.luma || other.gradient <= chosen.gradient) return false;
  }
  return rivals.size > 0;
}

/** A camera pan can disguise a one-frame timing error as a small crop shift.
 * Let adjacent timings adjust x by six pixels in either direction. Check the
 * whole overlap, rolling eight-frame windows and individual frames at cuts. */
function stableTiming(ref: Frame[], src: Frame[], path: number[], start: number) {
  for (const shift of [-2, -1, 1, 2]) {
    const lo = Math.max(0, -start - shift), hi = Math.min(ref.length, src.length - start - shift);
    if (hi - lo < 8) continue;
    let total = 0, rivalTotal = 0, window = 0, rivalWindow = 0;
    const costs: number[] = [], rivals: number[] = [];
    for (let i = lo; i < hi; i++) {
      const cost = difference(ref[i], src[start+i], path[i], 4);
      let rival = Infinity;
      for (let x = Math.max(0, path[i] - 6); x <= Math.min(TRAVEL, path[i] + 6); x++) {
        rival = Math.min(rival, difference(ref[i], src[start+i+shift], x, 4, rival));
      }
      if ((i < lo + 4 || i >= hi - 4) && rival < cost * .7) return false;
      costs.push(cost);
      rivals.push(rival);
      total += cost;
      rivalTotal += rival;
      window += cost - (costs[i-lo-8] ?? 0);
      rivalWindow += rival - (rivals[i-lo-8] ?? 0);
      if (i - lo >= 7 && rivalWindow <= window * .85) return false;
    }
    if (rivalTotal <= total * 1.01) return false;
  }
  return true;
}

function refine(ref: Frame[], src: Frame[], path: number[], initial: number) {
  function trial(start: number) {
    let error = 0;
    const path = ref.map((frame, i) => {
      const fit = locate(frame, src[start+i]);
      error += fit.error;
      return fit.x;
    });
    return {start, path, error};
  }
  const starts = candidateStarts(ref, src, path, initial);
  const [best, next] = Array.from(starts, trial).sort((a,b) => a.error - b.error);
  // The mean absolute error must stay below six luma levels across the run.
  if (!next || best.error >= 6 * AREA * ref.length || best.error === next.error) return;
  for (const k of [best.start - 1, best.start + 1]) {
    if (k >= 0 && k + ref.length <= src.length && !starts.has(k) && trial(k).error <= best.error) return;
  }
  if (uniqueTiming(ref, src, best.path, best.start) && stableTiming(ref, src, best.path, best.start)) return best;
}

// A second copy can be shifted or re-encoded, even in a file with no votes.
function distinctSource(ref: Frame[], takes: Takes, selected: string, path: number[], error: number) {
  const limit = error * 1.25 + AREA * ref.length * .5;
  for (const [id, src] of takes) {
    if (id === selected || src.length < ref.length) continue;
    for (const start of candidateStarts(ref, src, path, 0)) {
      let cost = 0;
      for (let i = 0; i < ref.length && cost <= limit; i++) {
        cost += difference(ref[i], src[start+i], path[i]);
      }
      if (cost <= limit) return false;
    }
  }
  return true;
}

/** First find consecutive frames that agree on a take and offset. Then
 * re-estimate the entire path and reject runs with competing explanations. */
export function searchMotion(reference: Frame[], takes: Takes, segments: Segment[],
                             progress: (value: number) => void = () => {}): (MotionPick | null)[] {
  const skip = new Uint8Array(reference.length);
  const seeds = collectSeeds(segments, takes, skip);
  const output: (MotionPick | null)[] = Array(reference.length).fill(null);
  const first = reference.map((frame, i) => {
    let best = 12 * AREA, winner: Seed | null = null, x = 0;
    if (i % 24 === 0) progress(.5 * i / reference.length);
    if (!skip[i]) for (const seed of seeds) {
      const src = seed.frames[i + seed.offset];
      if (!src) continue;
      const fit = locate(frame, src);
      if (fit.error < best) { winner = seed; best = fit.error; x = fit.x; }
      else if (fit.error === best) winner = null;
    }
    return {winner, x};
  });
  for (let i = 0, end; i < first.length; i = end) {
    const {winner} = first[i];
    end = i + 1;
    while (end < first.length && first[end].winner === winner) end++;
    if (!winner || end - i < MIN_RUN) continue;
    progress(.5 + .5 * i / first.length);
    const ref = reference.slice(i, end);
    const path = first.slice(i, end).map(f => f.x);
    const fit = refine(ref, winner.frames, path, i + winner.offset);
    if (!fit) continue;
    // Only split a path that passed timing checks as a whole. Splitting the
    // coarse estimates can turn a dropped frame into two plausible matches.
    for (let lo = 0, hi; lo < ref.length; lo = hi) {
      hi = lo + 1;
      while (hi < ref.length && !cropJump(fit.path[hi-1], fit.path[hi])) hi++;
      if (hi - lo < MIN_RUN) continue;
      const part = ref.slice(lo,hi);
      const piece = part.length === ref.length ? fit :
        refine(part, winner.frames, fit.path.slice(lo,hi), fit.start + lo);
      if (!piece || piece.path.some((x,j) => j > 0 && cropJump(piece.path[j-1],x)) ||
          !distinctSource(part, takes, winner.sourceId, piece.path, piece.error)) continue;
      for (let j = 0; j < piece.path.length; j++) {
        output[i+lo+j] = {sourceId: winner.sourceId, sourceStart: piece.start + j, x: piece.path[j]};
      }
    }
  }
  progress(1);
  return output;
}
