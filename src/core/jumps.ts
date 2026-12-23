import type { Candidate, Track } from "./types.ts";
import { resolveTiming, type Reviewed } from "./refine.ts";
import { DETAIL_RADIUS, DETAIL_STRIDE, stepAgreement } from "./detail.ts";

const STATES = 2 * DETAIL_RADIUS + 1;
const SWITCH = 0.5;
const SEARCH = 6;

interface MotionRun {
  start: number;
  offset: number;
  /** Did the transition into this run clearly beat the next best frame? */
  clear: boolean;
  supported: boolean;
}

// The source delta across a jump from x to y is a telescoping sum of
// consecutive changes. Summing packed deltas is approximate due to clipping.
// A repeated frame predicts zero change. A reverse step negates the sum.
function crossing(ref: Uint8Array, src: Uint8Array, t: number, x: number, y: number): number {
  const first = Math.min(x,y) + 1;
  const last = Math.max(x,y);
  const sign = x > y ? -1 : 1;
  let error = 0, power = 0;
  for (let k = 0; k < DETAIL_STRIDE; k++) {
    let h = 0, v = 0;
    for (let f = first; f <= last; f++) {
      const value = src[f * DETAIL_STRIDE + k];
      h += (value & 15) - 7;
      v += (value >> 4) - 7;
    }
    h = sign * Math.min(7, Math.max(-7, h));
    v = sign * Math.min(7, Math.max(-7, v));
    const cell = ref[t * DETAIL_STRIDE + k];
    const a = (cell & 15) - 7, b = (cell >> 4) - 7;
    error += (a - h) ** 2 + (b - v) ** 2;
    power += a * a + b * b + h * h + v * v;
  }
  return 1 - error / (power + 32);
}

// In the first pass switching waives one motion comparison. Decide exactly
// which delta belongs to the cut by scoring the *same* window for every
// possible boundary, including the predicted change across the jump.
function locate(ref: Uint8Array, src: Uint8Array, prev: MotionRun, run: MotionRun,
                end: number): MotionRun {
  const a = prev.offset, b = run.offset;
  const low = Math.max(run.start - SEARCH, Math.floor((prev.start + run.start) / 2) + 1, -b);
  const high = Math.min(run.start + SEARCH, Math.floor((run.start + end - 1) / 2),
    src.length / DETAIL_STRIDE - a);
  let start = run.start, best = -Infinity, second = -Infinity, fit = 0;
  let score = 0;
  // Shift one delta at a time from the incoming run to the outgoing one.
  for (let t = low; t <= high; t++) {
    if (t > low) {
      score += stepAgreement(ref, src, t - 1, t - 1 + a, true);
      score -= stepAgreement(ref, src, t, t + b, true);
    }
    const transition = crossing(ref, src, t, t - 1 + a, t + b);
    const value = score + transition;
    if (value > best || (value === best && Math.abs(t - run.start) < Math.abs(start - run.start))) {
      fit = transition;
      second = best;
      best = value;
      start = t;
    } else second = Math.max(second, value);
  }
  // With a poor fit, demand a larger lead over the next boundary.
  // Require at least half the residual of the proposed crossing.
  const margin = Math.max(0.1, (1 - fit) / 2);
  return {...run, start, clear:high > low && best - second >= margin && fit >= 0.2};
}

// A single inserted frame can be too short to pay for a second switch.
// Hold its neighbors fixed and try a different source frame just here.
// A rival can veto a placement but cannot take over the match.
function tipSupported(ref: Uint8Array, src: Uint8Array, t: number, frame: number,
                      prev: number | undefined, next: number | undefined, weak: boolean): boolean {
  const score = (at: number) =>
    (prev === undefined ? 0 : crossing(ref,src,t,prev,at)) +
    (next === undefined ? 0 : crossing(ref,src,t+1,at,next));
  // At a weak tip, require a distinct win. Else reject a clear conflict.
  const limit = score(frame) + (weak ? -0.05 : 0.1);
  if (limit >= (prev === undefined || next === undefined ? 1 : 2)) return true;
  const low = Math.max(0,frame - DETAIL_RADIUS);
  const high = Math.min(src.length / DETAIL_STRIDE - 1,frame + DETAIL_RADIUS);
  for (let f = low; f <= high; f++) if (f !== frame && score(f) > limit) return false;
  return true;
}

function supported(ref: Uint8Array, src: Uint8Array, runs: MotionRun[], i: number, end: number): boolean {
  const {start, offset} = runs[i];
  const count = end - start;
  if (count < 3) return false;
  let sum = 0;
  for (let t = start + 1; t < end; t++) sum += stepAgreement(ref,src,t,t+offset,true);
  const mean = sum / (count - 1);
  if (mean < 0.35) return false;
  const first = start + offset, last = end + offset - 1;
  const prev = i === 0 ? undefined : start - 1 + runs[i-1].offset;
  const next = runs[i+1] ? end + runs[i+1].offset : undefined;
  return tipSupported(ref,src,start,first,prev,first+1,
           stepAgreement(ref,src,start+1,first+1,true) < 0.65 * mean) &&
         tipSupported(ref,src,end-1,last,last-1,next,
           stepAgreement(ref,src,end-1,last,true) < 0.65 * mean);
}

/** Search only near one known take. Never use the delta at the first frame
 * of the group, which may contain a cut from an unrelated recording. */
function motionRuns(ref: Uint8Array, src: Uint8Array, start: number, end: number,
                           anchor: number): MotionRun[] | null {
  const count = end - start;
  if (count < 24) return null;
  const limit = src.length / DETAIL_STRIDE;
  const base = anchor - DETAIL_RADIUS;
  const back = new Uint8Array(count * STATES);
  let scores = new Float64Array(STATES);
  let next = new Float64Array(STATES);
  const fixed = new Float64Array(STATES);
  let leader = 0;
  for (let i = 0; i < STATES; i++) {
    if (start + base + i < 0 || start + base + i >= limit) scores[i] = fixed[i] = -Infinity;
    if (scores[i] > scores[leader]) leader = i;
  }
  for (let t = start + 1; t < end; t++) {
    // Use a different predecessor for an actual change. Switching to
    // the same offset would erase the cost of a conflicting delta.
    let runner = leader === 0 ? 1 : 0;
    for (let j = 0; j < STATES; j++) {
      if (j !== leader && scores[j] > scores[runner]) runner = j;
    }
    let win = 0;
    for (let i = 0; i < STATES; i++) {
      const u = t + base + i;
      if (u < 0 || u >= limit) next[i] = fixed[i] = -Infinity;
      else {
        const reward = u === 0 ? 0 : stepAgreement(ref, src, t, u);
        fixed[i] += reward;
        const keep = scores[i] + reward;
        const predecessor = i === leader ? runner : leader;
        const change = scores[predecessor] - SWITCH;
        next[i] = Math.max(keep, change);
        back[(t - start) * STATES + i] = keep >= change ? i : predecessor;
      }
      if (next[i] > next[win]) win = i;
    }
    leader = win;
    const temp = scores;
    scores = next;
    next = temp;
  }
  if (!Number.isFinite(scores[leader]) || scores[leader] < Math.max(0, ...fixed) + 1) return null;
  const path: MotionRun[] = [];
  for (let t = end - 1; t >= start; t--) {
    const previous = back[(t - start) * STATES + leader];
    if (t === start || previous !== leader) path.push({start:t, offset:base + leader, clear:true, supported:false});
    leader = previous;
  }
  if (path.length < 2 || path.length * 8 > count) return null;
  path.reverse();
  const runs = path.map((run,i) => !i ? run :
    locate(ref, src, path[i-1], run, path[i+1]?.start ?? end));
  for (const [i,run] of runs.entries()) {
    run.supported = supported(ref,src,runs,i,runs[i+1]?.start ?? end);
  }
  return runs;
}

// Do not bridge gaps, overflow-only matches or uncertainty over which take
// was used. At proxy resolutions a strong transition can land frames late.
function anchorOf(shot: Reviewed): Candidate | undefined {
  if (shot.match) return shot.match;
  const choices = shot.competitors;
  if (choices?.length && choices.every(c => c.sourceId === choices[0].sourceId)) return choices[0];
}

export function repairJumps(timeline: Reviewed[], reference: Track, sources: Track[],
                            check: (start:number, end:number, source:number, offset:number) => Reviewed): Reviewed[] {
  if (!reference.detail) return timeline;
  const updated: Reviewed[] = [];
  const byId = new Map(sources.map((track,source) => [track.id, {track,source}]));
  for (let i = 0; i < timeline.length;) {
    const first = timeline[i];
    const anchor = anchorOf(first);
    const take = anchor && byId.get(anchor.sourceId);
    if (!anchor || !take?.track.detail || take.track.width !== reference.width ||
        take.track.height !== reference.height) {
      updated.push(first);
      i++;
      continue;
    }
    const offset = anchor.sourceStart - first.start;
    const group = [first];
    while (++i < timeline.length) {
      const next = timeline[i];
      const c = anchorOf(next);
      if (!c || c.sourceId !== anchor.sourceId ||
          Math.abs(c.sourceStart - next.start - offset) > DETAIL_RADIUS) break;
      group.push(next);
    }
    const end = group.at(-1)!.end;
    const runs = motionRuns(reference.detail, take.track.detail, first.start, end, offset);
    if (!runs || !coversCuts(group,runs)) {
      updated.push(...group);
      continue;
    }
    for (const [index,run] of runs.entries()) {
      const next = runs[index+1];
      const finish = next?.start ?? end;
      const piece = check(run.start, finish, take.source, run.offset);
      // Recheck each in-point from scratch. A transition alone cannot
      // establish a source file, overrule an RGB tie or eliminate a duplicate.
      const clear = run.supported && run.clear && (!next || next.clear);
      const calibrated = clear ? resolveTiming([piece],reference,[take.track])[0] : piece;
      const pick = calibrated.match;
      if (clear && pick?.sourceId === anchor.sourceId && pick.sourceStart === run.start + run.offset) {
        updated.push(calibrated);
      } else if (piece.match) {
        updated.push({...piece, status:"ambiguous", match:null,
          alternatives:[piece.match,...piece.alternatives]});
      } else {
        updated.push(piece);
      }
    }
  }
  return updated;
}

// Keep the old segmentation unless every original cut has a distinct
// counterpart within the local boundary search. Never join two shots.
function coversCuts(group: Reviewed[], runs: MotionRun[]): boolean {
  let j = 1;
  for (let i = 1; i < group.length; i++) {
    while (j < runs.length && runs[j].start < group[i].start - SEARCH) j++;
    if (j === runs.length || runs[j].start > group[i].start + SEARCH) return false;
    j++;
  }
  return true;
}
