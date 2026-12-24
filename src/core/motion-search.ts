import { motionProbes } from "./motion-probes.ts";
import { MARGIN, motionGrid, supportsMotionWidth, type MotionGrid } from "./motion-grid.ts";
import { isPortrait, isWide } from "./portrait-geometry.ts";
import type { Edit, Segment } from "./types.ts";

/** One result per reference frame. sourceStart is that frame's position in the take. */
export interface MotionPick {
  sourceId: string;
  sourceStart: number;
  x: number;
}

const MAX_BYTES = 48 * 1024 * 1024;
// Compare the shared presentation grid, never a rounded display rate.
const MOTION_RATES = [24000/1001, 24, 25, 30000/1001, 30];
export const MIN_RUN = 16;

// A sharp jump can hide a cut between two recordings with the same
// background. A strong prefix must not vouch for the following frames.
export function cropJump(left:number, right:number, width = 404) {
  return Math.abs(right-left) > width / 8;
}

/** Cheap preflight for an existing edit. Decoding must still verify the media. */
export function motionIssue(edit: Edit): "MOTION_LIMIT" | "MOTION_FORMAT" | null {
  const {reference, sources} = edit;
  const {width, height, fps} = reference;
  if (!edit.portrait || !isPortrait(width, height) || ![360, 720, 1080].includes(width) ||
      !MOTION_RATES.includes(fps) || !sources.length ||
      sources.some(s => !isWide(s.width, s.height) || !supportsMotionWidth(s.width) ||
        s.width !== sources[0].width || s.fps !== fps)) return "MOTION_FORMAT";
  const frames = sources.reduce((sum, s) => sum + s.frameCount, 0);
  const grid = motionGrid(sources[0].width);
  const bytes = grid.rows * (reference.frameCount * grid.crop + frames * grid.width);
  return reference.frameCount > 30 * fps || bytes > MAX_BYTES ? "MOTION_LIMIT" : null;
}

// Each row of the profile holds one luma sample per native column.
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

function difference(grid: MotionGrid, ref: Frame, src: Frame, x: number, step = 1, limit = Infinity) {
  let sum = 0;
  for (let y = 0; y < grid.rows; y++) {
    const r = y * grid.crop, s = y * grid.width + x;
    for (let c = MARGIN; c < grid.crop - MARGIN; c += step) sum += Math.abs(ref[r+c] - src[s+c]);
    if (sum >= limit) break;
  }
  return sum;
}

// Scan sparse samples on a regular grid, then search the winning neighborhood
// at full resolution. Both passes include the leftmost and rightmost crops.
function locate(grid: MotionGrid, ref: Frame, src: Frame) {
  let lowest = Infinity, peak = 0;
  const step = grid.scanStep;
  for (let x = 0; ; x = Math.min(grid.travel, x + step)) {
    let sum = 0;
    for (let y = 1; y < grid.rows; y += 2) {
      const r = y * grid.crop, s = y * grid.width + x;
      for (let c = 8; c < grid.crop - 2; c += 16) sum += Math.abs(ref[r+c] - src[s+c]);
      if (sum >= lowest) break;
    }
    if (sum < lowest) { lowest = sum; peak = x; }
    if (x === grid.travel) break;
  }
  let error = Infinity, best = 0;
  for (let x = Math.max(0, peak - step); x <= Math.min(grid.travel, peak + step); x++) {
    const sum = difference(grid, ref, src, x, 1, error);
    if (sum < error) { error = sum; best = x; }
  }
  return {error, x: best};
}

// Verify a proposed position against every native column. Use its actual
// error as the bound. Once the partial sum exceeds it, no remaining row can
// improve that offset. Adjacent pixels may tie on a rescaled half-pixel edge.
function verifyPosition(grid: MotionGrid, ref: Frame, src: Frame, initial: number) {
  let best = initial, error = difference(grid, ref, src, initial);
  let first = initial, last = initial;
  for (let x = 0; x <= grid.travel; x++) {
    if (x === initial) continue;
    const sum = difference(grid, ref, src, x, 1, error+1);
    if (sum < error) {
      error = sum;
      first = last = best = x;
    } else if (sum === error) {
      first = Math.min(first, x);
      last = Math.max(last, x);
    }
  }
  return {x:best, error, tied:last-first > 1};
}

/** Compare 13 evenly spaced frames at every possible in-point. Keep the
 * original first-pass timing and the four closest fits across the whole take. */
function candidateStarts(grid: MotionGrid, ref: Frame[], src: Frame[], path: number[], initial: number) {
  const scores = new Float64Array(src.length - ref.length + 1);
  for (let t = 0; t <= 12; t++) {
    const i = Math.floor(t * (ref.length - 1) / 12);
    for (let start = 0; start < scores.length; start++) {
      let sum = 0;
      const view = ref[i], frame = src[start+i];
      for (let y = 1; y < grid.rows; y += 2) {
        const r = y * grid.crop, s = y * grid.width + path[i];
        for (let c = MARGIN; c < grid.crop - MARGIN; c += 12) sum += Math.abs(view[r+c] - frame[s+c]);
      }
      scores[start] += sum;
    }
  }
  const top = Array.from(scores.keys()).sort((a,b) => scores[a] - scores[b]).slice(0, 4);
  return new Set([initial, ...top]);
}

function fixedPathCost(grid: MotionGrid, ref: Frame[], src: Frame[], path: number[], start: number) {
  let luma = 0, gradient = 0;
  for (let i = 0; i < ref.length; i++) {
    const view = ref[i], frame = src[start+i];
    for (let y = 0; y < grid.rows; y++) {
      const r = y * grid.crop, s = y * grid.width + path[i];
      for (let c = MARGIN; c < grid.crop - MARGIN; c++) {
        const delta = frame[s+c] - view[r+c];
        luma += Math.abs(delta);
        if (y > 0) gradient += Math.abs(delta - (frame[s+c-grid.width] - view[r+c-grid.crop]));
      }
    }
  }
  return {luma, gradient};
}

/** Holding the crop fixed, the chosen time must win on both brightness
 * and vertical gradients, including against one-frame shifts of each rival. */
function uniqueTiming(grid: MotionGrid, ref: Frame[], src: Frame[], path: number[], start: number) {
  const rivals = new Set<number>();
  for (const entry of candidateStarts(grid, ref, src, path, start)) {
    for (let k = entry - 1; k <= entry + 1; k++) {
      if (k !== start && k >= 0 && k + ref.length <= src.length) rivals.add(k);
    }
  }
  const chosen = fixedPathCost(grid, ref, src, path, start);
  for (const k of rivals) {
    const other = fixedPathCost(grid, ref, src, path, k);
    if (other.luma <= chosen.luma || other.gradient <= chosen.gradient) return false;
  }
  return rivals.size > 0;
}

/** A camera pan can disguise a one-frame timing error as a small crop shift.
 * Allow lateral motion proportional to the source resolution. Check the
 * whole overlap, rolling eight-frame windows and individual frames at cuts. */
function stableTiming(grid: MotionGrid, ref: Frame[], src: Frame[], path: number[], start: number) {
  for (const shift of [-2, -1, 1, 2]) {
    const lo = Math.max(0, -start - shift), hi = Math.min(ref.length, src.length - start - shift);
    if (hi - lo < 8) continue;
    const radius = Math.abs(shift) * grid.panRadius;
    let total = 0, rivalTotal = 0, window = 0, rivalWindow = 0;
    const costs: number[] = [], rivals: number[] = [];
    for (let i = lo; i < hi; i++) {
      const cost = difference(grid, ref[i], src[start+i], path[i], 4);
      let rival = Infinity;
      for (let x = Math.max(0, path[i] - radius); x <= Math.min(grid.travel, path[i] + radius); x++) {
        const test = difference(grid, ref[i], src[start+i+shift], x, 4, rival);
        if (test < rival) rival = test;
      }
      if ((i < lo + 4 || i >= hi - 4) && rival < cost * .7) return false;
      // A dropped frame just inside a cut can leave only the first or
      // last picture mistimed. Check the whole profile for both signals
      // before letting one frame veto a long, otherwise consistent shot.
      if ((i === 0 && shift === -1) || (i === ref.length-1 && shift === 1)) {
        const rivalX = verifyPosition(grid, ref[i], src[start+i+shift], path[i]).x;
        const chosen = fixedPathCost(grid,[ref[i]],src,[path[i]],start+i);
        const other = fixedPathCost(grid,[ref[i]],src,[rivalX],start+i+shift);
        if (other.luma < chosen.luma*.9 && other.gradient < chosen.gradient*.9) return false;
      }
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

// Even when the proposed crop is correct, the camera may have panned
// faster than the small correction window used for rolling comparisons.
// Refit both adjacent times over the full width of every proposed shot.
function beatsNeighbors(grid: MotionGrid, ref: Frame[], src: Frame[], path: number[], start: number, error: number) {
  for (const t of [start-1, start+1]) {
    if (t < 0 || t + ref.length > src.length) continue;
    let rival = 0;
    for (let i = 0; i < ref.length && rival <= error; i++) {
      rival += verifyPosition(grid, ref[i], src[t+i], path[i]).error;
    }
    if (rival <= error) return false;
  }
  return true;
}

function refine(grid: MotionGrid, ref: Frame[], src: Frame[], path: number[], initial: number) {
  function trial(start: number) {
    let error = 0;
    const path = ref.map((frame, i) => {
      const fit = locate(grid, frame, src[start+i]);
      error += fit.error;
      return fit.x;
    });
    return {start, path, error};
  }
  const starts = candidateStarts(grid, ref, src, path, initial);
  const [best, next] = Array.from(starts, trial).sort((a,b) => a.error - b.error);
  // The mean absolute error must stay below six luma levels across the run.
  if (!next || best.error >= 6 * grid.area * ref.length || best.error === next.error) return;
  best.error = 0;
  for (let i = 0; i < ref.length; i++) {
    const position = verifyPosition(grid, ref[i], src[best.start+i], best.path[i]);
    if (position.tied) return;
    best.path[i] = position.x;
    best.error += position.error;
  }
  if (uniqueTiming(grid, ref, src, best.path, best.start) &&
      stableTiming(grid, ref, src, best.path, best.start) &&
      beatsNeighbors(grid, ref, src, best.path, best.start, best.error)) return best;
}

// A second copy can be shifted or re-encoded, even in a file with no votes.
function distinctSource(grid: MotionGrid, ref: Frame[], takes: Takes, selected: string, path: number[], error: number) {
  const limit = error * 1.25 + grid.area * ref.length * .5;
  for (const [id, src] of takes) {
    if (id === selected || src.length < ref.length) continue;
    for (const start of candidateStarts(grid, ref, src, path, 0)) {
      let cost = 0;
      for (let i = 0; i < ref.length && cost <= limit; i++) {
        cost += difference(grid, ref[i], src[start+i], path[i]);
      }
      if (cost <= limit) return false;
    }
  }
  return true;
}

// A shifted copy can miss every coarse vote. Check the selected take
// directly against all other placements, even ones with no votes. Treat
// strips as indistinguishable if every profile sample is within one level.
function uniqueStrip(grid: MotionGrid, takes: Takes, selected: string, first: number, path: number[]) {
  const chosen = takes.get(selected)!;
  const {width,rows,crop,travel} = grid;
  // Pick two contrasting samples in the same row to skip most columns.
  // Otherwise black and white borders could match at every offset.
  const probes = path.map((x,i)=>{
    const frame = chosen[first+i];
    let low = MARGIN, high = MARGIN;
    for (let row=0; row<rows; row++) {
      let a = row*width + MARGIN, b = a;
      for (let c=MARGIN; c<crop-MARGIN; c+=8) {
        const at = row*width+c, value = frame[x+at];
        if (value < frame[x+a]) a = at;
        if (value > frame[x+b]) b = at;
      }
      if (frame[x+b]-frame[x+a] > frame[x+high]-frame[x+low]) { low = a; high = b; }
    }
    return {frame,x,low,high};
  });
  // A fixed title can dominate even the highest-contrast row. Cross-check
  // other heights before doing a full scan. Bound that scan in samples.
  const checks = [1,2,3].map(k=>Math.floor(k*rows/4)*width + Math.floor(k*crop/4));
  let budget = 16 * grid.area * path.length;
  for (const [id,frames] of takes) {
    nextStart: for (let t=0; t+path.length<=frames.length; t++) {
      if (id===selected && t===first) continue;
      for (let i=0; i<path.length; i++) {
        const {frame,x,low,high} = probes[i], candidate = frames[t+i];
        let found = false;
        column: for (let pos=0; pos<=travel; pos++) {
          if (Math.abs(candidate[pos+low]-frame[x+low])>1 || Math.abs(candidate[pos+high]-frame[x+high])>1) continue;
          for (const at of checks) {
            if (Math.abs(frame[x+at]-candidate[pos+at])>1) continue column;
          }
          for (let row=0; row<rows; row++) {
            const at = row*width;
            for (let c=MARGIN; c<crop-MARGIN; c++) {
              if (--budget < 0) return false;
              if (Math.abs(frame[at+x+c]-candidate[at+pos+c])>1) continue column;
            }
          }
          found = true;
          break;
        }
        if (!found) continue nextStart;
      }
      return false;
    }
  }
  return true;
}

/** First find consecutive frames that agree on a take and offset. Then
 * re-estimate the entire path and reject runs with competing explanations. */
export function searchMotion(reference: Frame[], takes: Takes, segments: Segment[],
                             progress: (value: number) => void = () => {}, grid = motionGrid(1280)): (MotionPick | null)[] {
  const skip = new Uint8Array(reference.length);
  const seeds = collectSeeds(segments, takes, skip);
  const output: (MotionPick | null)[] = Array(reference.length).fill(null);
  progress(0);
  if (reference.length < MIN_RUN || !skip.includes(0)) {
    progress(1);
    return output;
  }
  const probes = motionProbes(grid, reference, takes, skip, value => progress(.25*value));
  // A new seed close to a first-pass offset can fragment a valid run.
  // Prefer refinement of the existing seed. Limit additions to at most
  // one per minimum-length shot even on rapidly alternating material.
  let remaining = Math.floor(reference.length / MIN_RUN);
  for (const {sourceId,offset} of probes.seeds()) {
    if (!seeds.some(s => s.sourceId===sourceId && Math.abs(s.offset-offset)<=4)) {
      seeds.push({sourceId,offset,support:0,frames:takes.get(sourceId)!});
      if (--remaining === 0) break;
    }
  }
  function independent(start:number, end:number, selected:string, sourceStart:number, error:number, path:number[]) {
    const rivals = probes.rivals(start,end,selected,sourceStart);
    // Bound work on static or looping footage. If verification cannot
    // finish, leave this range unresolved.
    let budget = 96 * (end-start);
    for (const {frames,first,otherFile} of rivals) {
      const limit = otherFile ? error * 1.25 + grid.area*(end-start)*.5 : error * 1.01 + grid.area*(end-start)*.05;
      let cost = 0;
      for (let i = start; i < end && cost <= limit; i++) {
        if (--budget < 0) return false;
        cost += locate(grid,reference[i],frames[first+i-start]).error;
      }
      if (cost <= limit) return false;
    }
    return uniqueStrip(grid,takes,selected,sourceStart,path);
  }
  const boundaries = new Set<number>();
  for (const segment of segments) {
    if (segment.status === "matched") {
      boundaries.add(segment.start);
      boundaries.add(segment.end);
    }
  }
  const first = reference.map((frame, i) => {
    let best = 12 * grid.area, winner: Seed | null = null, x = 0;
    if (i % 24 === 0) progress(.25 + .25 * i / reference.length);
    if (!skip[i]) for (const seed of seeds) {
      const src = seed.frames[i + seed.offset];
      if (!src) continue;
      const fit = locate(grid, frame, src);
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
    const fit = refine(grid, ref, winner.frames, path, i + winner.offset);
    if (!fit) continue;
    // Only split a path that passed timing checks as a whole. Splitting the
    // coarse estimates can turn a dropped frame into two plausible matches.
    for (let lo = 0, hi; lo < ref.length; lo = hi) {
      hi = lo + 1;
      while (hi < ref.length && !cropJump(fit.path[hi-1], fit.path[hi], grid.crop)) hi++;
      if (hi - lo < MIN_RUN) continue;
      const part = ref.slice(lo,hi);
      const piece = part.length === ref.length ? fit :
        refine(grid, part, winner.frames, fit.path.slice(lo,hi), fit.start + lo);
      if (!piece || piece.path.some((x,j) => j > 0 && cropJump(piece.path[j-1],x,grid.crop)) ||
          !distinctSource(grid, part, takes, winner.sourceId, piece.path, piece.error)) continue;
      // A matched shot and the adjacent gaps become separate review
      // decisions. A duplicate of just the gap must also be able to veto it.
      for (let a = 0, b; a < piece.path.length; a = b) {
        b = a + 1;
        while (b < piece.path.length && !boundaries.has(i+lo+b)) b++;
        if (b-a >= MIN_RUN) {
          let error = piece.error;
          if (b-a !== part.length) {
            const view = part.slice(a,b), path = piece.path.slice(a,b);
            const sourceStart = piece.start + a;
            if (!stableTiming(grid, view, winner.frames, path, sourceStart)) continue;
            error = fixedPathCost(grid, view, winner.frames, path, sourceStart).luma;
            if (!beatsNeighbors(grid, view, winner.frames, path, sourceStart, error)) continue;
          }
          if (!independent(i+lo+a,i+lo+b,winner.sourceId,piece.start+a,error,piece.path.slice(a,b))) continue;
        }
        for (let j = a; j < b; j++) {
          output[i+lo+j] = {sourceId:winner.sourceId, sourceStart:piece.start+j, x:piece.path[j]};
        }
      }
    }
  }
  progress(1);
  return output;
}
