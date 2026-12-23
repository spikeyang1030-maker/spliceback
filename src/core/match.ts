import { indexFrames } from "./frame-index.ts";
import { repairJumps } from "./jumps.ts";
import { motionSuggestions } from "./detail.ts";
import { resolveTiming, type Reviewed } from "./refine.ts";
import { STRIDE, type Candidate, type Segment, type Track } from "./types.ts";

// Constant speed at equal frame rates gives one invariant per edit:
// sourceFrame = referenceFrame + offset, even across index probe gaps.
interface Placement {
  source: number;
  offset: number;
  key: number;
}
interface Vote extends Placement {
  weight: number;
  overflow: boolean;
}
interface Path {
  placement: Placement | null;
  score: number;
  start: number;
  previous: Path | null;
}

const PROBE_STEP = 2;
const BLOCK = 12;
const ERROR_LIMIT = 8;
const END_COST = 1.2;

function errorLimit(track: Track, frame: number): number {
  // A small absolute error alone says little about a low-contrast frame.
  // Require it to beat the spatial variation in the most informative channel.
  const start = frame * STRIDE;
  let variance = 0;
  for (let c = 0; c < 3; c++) {
    let sum = 0, squares = 0;
    for (let i = start + c; i < start + STRIDE; i += 3) {
      const x = track.pixels[i];
      sum += x;
      squares += x * x;
    }
    const n = STRIDE / 3;
    variance = Math.max(variance, (squares - sum * sum / n) / n);
    if (variance >= 100) return ERROR_LIMIT;
  }
  return variance <= 16 ? 0 : 0.8 * Math.sqrt(variance);
}

function error(reference: Track, t: number, source: Track, s: number): number {
  if (s < 0 || s >= source.frameCount) return Infinity;
  let sum = 0;
  // Per-cell robust absolute loss. Outliers (titles, logos) have a small
  // residual slope so movement of a small high-contrast object still counts.
  for (let i = t * STRIDE, j = s * STRIDE; i < (t + 1) * STRIDE; i += 3, j += 3) {
    const d = (Math.abs(reference.pixels[i] - source.pixels[j])
      + Math.abs(reference.pixels[i + 1] - source.pixels[j + 1])
      + Math.abs(reference.pixels[i + 2] - source.pixels[j + 2])) / 3;
    sum += d <= 20 ? d : 20 + (d - 20) * 0.05;
  }
  return sum / (STRIDE / 3);
}

function ranked(groups: Vote[][]): Vote[] {
  const totals = new Map<number, Vote>();
  for (const hits of groups) {
    for (const hit of hits) {
      const current = totals.get(hit.key);
      if (current) {
        current.weight += hit.weight;
        current.overflow &&= hit.overflow;
      }
      else totals.set(hit.key, { ...hit });
    }
  }
  return Array.from(totals.values()).sort((a, b) => b.weight - a.weight);
}

function closed(path: Path) {
  return path.score - (path.placement ? END_COST : 0);
}

function best(paths: Map<number, Path>): Path {
  let winner = paths.get(0)!; // The gap state is always reachable.
  for (const path of paths.values()) if (closed(path) > closed(winner)) winner = path;
  return winner;
}

function step(reference: Track, sources: Track[], frame: number, limit: number,
              active: Map<number, Placement>, prior: Map<number, Path>): Map<number, Path> {
  // Switching costs factor into leaving and entering a run. Every state can
  // share the best closed path, making this linear in the active set size.
  const parent = best(prior);
  const next = new Map<number, Path>();
  next.set(0, parent.placement === null ? parent : {
    score: closed(parent), placement: null, start: frame, previous: parent,
  });
  if (limit === 0) return next;
  const losses: number[] = [];
  let minimum = limit;
  for (const { source, offset } of active.values()) {
    const loss = error(reference, frame, sources[source], frame + offset);
    losses.push(loss);
    minimum = Math.min(minimum, loss);
  }
  let index = 0;
  for (const placement of active.values()) {
    const { key } = placement;
    const loss = losses[index++];
    if (loss > limit * 1.5) continue;
    // A one-level difference matters more in a pristine shot than in
    // noisy footage. This helps recover small same-source jumps in slow pans.
    const regret = (loss - minimum) / (1 + loss);
    const previous = prior.get(key);
    const startScore = closed(parent) - END_COST;
    const extend = previous && previous.score >= startScore;
    next.set(key, {
      placement,
      score: (extend ? previous.score : startScore) + 1 - loss / limit - regret,
      start: extend ? previous.start : frame,
      previous: extend ? previous.previous : parent,
    });
  }
  return next;
}

function intervalLoss(reference: Track, track: Track, start: number, end: number,
                      offset: number, limits?: Float32Array): number {
  if (start + offset < 0 || end + offset > track.frameCount) return Infinity;
  let total = 0;
  for (let t = start; t < end; t++) {
    const loss = error(reference, t, track, t + offset);
    const limit = limits ? limits[t] : errorLimit(reference,t);
    if ((!limits && !limit) || loss > limit * 1.5) return Infinity;
    total += loss;
  }
  return total / (end - start);
}

/** Score a proposed continuous span against the same RGB limits as recovery. */
export function continuityScore(ref: Track, src: Track, start: number, end: number, pos: number): number | null {
  const mean = intervalLoss(ref,src,start,end,pos-start);
  return mean <= ERROR_LIMIT ? 1 - mean / 32 : null;
}

function review(reference: Track, sources: Track[], start: number, end: number,
                chosen: Placement, votes: Vote[], limits: Float32Array): Reviewed {
  // Verify whole intervals, including both neighbours of the winning offset.
  // A source that ends inside the interval cannot be offered for replacement.
  const options = new Map<number, Placement>();
  for (const delta of [0, -1, 1]) {
    options.set(chosen.key + delta, { ...chosen, key: chosen.key + delta, offset: chosen.offset + delta });
  }
  for (const vote of votes.slice(0, 12)) options.set(vote.key, vote);
  const results: { candidate: Candidate; track: Track; loss: number }[] = [];
  for (const { source, offset } of options.values()) {
    const track = sources[source];
    const loss = intervalLoss(reference, track, start, end, offset, limits);
    if (loss > ERROR_LIMIT) continue;
    results.push({
      track, loss,
      candidate: { sourceId: track.id, sourceStart: start + offset, score: 1 - loss / 32 },
    });
  }
  results.sort((a, b) => a.loss - b.loss);
  if (!results.length) return { start, end, status: "missing", match: null, alternatives: [] };
  const top = results[0];
  const tolerance = 0.01 + top.loss * 0.02;
  const tied = results.filter(r => {
    // Re-encoding a duplicate can make it marginally closer to the export
    // than the original. Allow that uncertainty between independent intervals,
    // while preserving frame-level precision inside the same moving shot.
    const separate = r.track !== top.track ||
      Math.abs(r.candidate.sourceStart - top.candidate.sourceStart) >= end - start;
    // A compressed image can favour a nearby but wrong frame. Let the
    // timing check examine a wider band when the RGB fit is noisy.
    return r.loss - top.loss <= tolerance + (separate ? 0.35 : Math.min(0.35, 0.08 * top.loss));
  });
  // If every vote came from a truncated tie, even a perfect visible
  // candidate may have an unseen duplicate. Do not promote it via motion.
  if (votes.length && votes.every(v => v.overflow)) {
    return { start, end, status: "ambiguous", match: null, alternatives: tied.slice(0, 4).map(r => r.candidate) };
  }
  // If holding a single frame would explain the edit just as well, there is
  // no evidence for the timing, even if only one full-length interval fits.
  const still = top.candidate.sourceStart + Math.floor((end - start) / 2);
  let baseline = 0;
  for (let t = start; t < end; t++) baseline += error(reference, t, top.track, still);
  const staticFit = baseline / (end - start) <= top.loss + tolerance;
  if (staticFit || tied.length > 1) {
    const competitors = tied.map(r => r.candidate);
    return { start, end, status: "ambiguous", match: null, alternatives: competitors.slice(0, 4),
      competitors, staticFit };
  }
  return {
    start, end, status: "matched", match: top.candidate,
    alternatives: results.slice(1, 4).map(r => r.candidate),
  };
}

// Run only after the automatic timing and boundary decisions. Even excellent
// agreement inside a shot can hide a jump at one of its ends.
function suggest({competitors, staticFit:_, ...segment}: Reviewed, reference: Track,
                 sources: Track[], limits: Float32Array, span: number): Segment {
  if (segment.status !== "ambiguous" || !reference.detail || !competitors?.length) return segment;
  const {sourceId, score} = competitors[0];
  if (competitors.some(c => c.sourceId !== sourceId)) return segment;
  const track = sources.find(s => s.id === sourceId);
  if (!track?.detail) return segment;
  const {start, end} = segment;
  const ranked = motionSuggestions(reference.detail, track.detail, start, end,
    competitors.map(c => c.sourceStart), span);
  if (!ranked.length) return segment;
  const picks = new Map<number, Candidate>();
  const bestLoss = (1 - score) * 32;
  for (const sourceStart of ranked) {
    const loss = intervalLoss(reference, track, start, end, sourceStart - start, limits);
    if (loss > ERROR_LIMIT || loss > bestLoss * 1.02 + 0.36) continue;
    picks.set(sourceStart, {sourceId, sourceStart, score:1 - loss / 32});
    if (picks.size === 4) break;
  }
  // Retain every former suggestion. The displayed percentages still measure
  // RGB similarity, never an inferred probability that the timing is right.
  for (const c of segment.alternatives) picks.set(c.sourceStart, c);
  return {...segment, alternatives:[...picks.values()]};
}

// Whole-interval calibration can move two different paths to the same
// offset. Keep only alternatives verified on both sides of a removed cut.
function coalesce(segments: Segment[]): Segment[] {
  const result: Segment[] = [];
  for (const next of segments) {
    const prev = result.at(-1);
    if (!prev?.match || !next.match || prev.end !== next.start) {
      result.push(next);
      continue;
    }
    const left = prev.end - prev.start;
    const right = next.end - next.start;
    const continuous = (a: Candidate, b: Candidate) =>
      a.sourceId === b.sourceId && a.sourceStart + left === b.sourceStart;
    if (!continuous(prev.match, next.match)) {
      result.push(next);
      continue;
    }
    const merge = (a: Candidate, b: Candidate): Candidate => ({
      ...a, score: (a.score * left + b.score * right) / (left + right),
    });
    prev.match = merge(prev.match, next.match);
    prev.alternatives = prev.alternatives.flatMap(a => {
      const b = next.alternatives.find(candidate => continuous(a, candidate));
      return b ? [merge(a, b)] : [];
    }).sort((a, b) => b.score - a.score);
    prev.end = next.end;
  }
  return result;
}

export function matchTimeline(reference: Track, sources: Track[], onProgress?: (fraction: number) => void): Segment[] {
  const count = reference.frameCount;
  onProgress?.(0);
  if (!count || sources.length === 0) {
    onProgress?.(1);
    return count ? [{ start: 0, end: count, status: "missing", match: null, alternatives: [] }] : [];
  }
  const nearest = indexFrames(sources, f => onProgress?.(0.25 * f));
  // Reserve 0 for gaps. Each source owns a disjoint range of offset keys.
  const width = count + sources.reduce((max, s) => Math.max(max, s.frameCount), 0);
  const probes: Vote[][] = [];
  const limits = new Float32Array(count);
  for (let t = 0; t < count; t++) limits[t] = errorLimit(reference, t);
  for (let t = 0; t < count; t += PROBE_STEP) {
    const votes: Vote[] = [];
    if (limits[t] > 0) {
      for (const { source, frame, overflow } of nearest(reference, t)) {
        const loss = error(reference, t, sources[source], frame);
        if (loss > limits[t]) continue;
        const offset = frame - t;
        votes.push({ source, offset, key: source * width + count + offset, weight: 1 / (1 + loss), overflow });
      }
    }
    probes.push(votes.sort((a, b) => b.weight - a.weight).slice(0, 8));
    if (t % 128 === 0) onProgress?.(0.25 + 0.25 * t / count);
  }
  const range = (a: number, b: number) => probes.slice(Math.ceil(Math.max(0, a) / PROBE_STEP), Math.ceil(b / PROBE_STEP));
  let paths = new Map<number, Path>([[0, { placement: null, start: 0, score: 0, previous: null }]]);
  for (let start = 0; start < count; start += BLOCK) {
    const end = Math.min(count, start + BLOCK);
    const active = new Map<number, Placement>();
    // Share both votes and local winners across boundaries. A cut on the
    // final unprobed frame depends on evidence from the following block,
    // even when similar offsets in the outgoing shot win every overall slot.
    const window = range(start - BLOCK / 2, end + BLOCK / 2);
    for (const vote of ranked(window).slice(0, 8)) active.set(vote.key, vote);
    for (const hits of window) for (const vote of hits.slice(0, 2)) active.set(vote.key, vote);
    const carry = [...paths.values()].sort((a, b) => b.score - a.score).slice(0, 4);
    for (const { placement } of carry) if (placement) active.set(placement.key, placement);
    for (let t = start; t < end; t++) paths = step(reference, sources, t, limits[t], active, paths);
    if (start % (BLOCK * 8) === 0) onProgress?.(0.5 + 0.3 * start / count);
  }

  const check = (start:number, end:number, placement:Placement) =>
    review(reference, sources, start, end, placement, ranked(range(start, end)), limits);
  const timeline: Reviewed[] = [];
  let end = count;
  for (let path: Path | null = best(paths); path; path = path.previous) {
    const { start, placement } = path;
    if (start === end) continue; // Empty initial gap when the first frame matches.
    if (placement) timeline.push(check(start, end, placement));
    else timeline.push({ start, end, status: "missing", match: null, alternatives: [] });
    end = start;
    if (timeline.length % 32 === 0) onProgress?.(1 - 0.2 * end / count);
  }
  timeline.reverse();
  // Keep the original neighbors for the timing veto. A new boundary must
  // never silently enable a match outside the group being reconsidered.
  const calibrated = resolveTiming(timeline, reference, sources);
  const original = timeline.map((shot,i) => calibrated[i].match ? calibrated[i] : shot);
  const resolved = repairJumps(original, reference, sources, (start,end,source,offset) =>
    check(start, end, {source,offset,key:source * width + count + offset}));
  // Share a fixed budget across pending frames. This scans short takes in
  // full while bounding the extra work for long and highly repetitive edits.
  const pending = resolved.reduce((n,s) => s.status === "ambiguous" ? n + s.end - s.start : n, 0);
  const span = Math.min(1024, Math.floor(8_000_000 / Math.max(1, pending)));
  const shots = coalesce(resolved.map(s => suggest(s,reference,sources,limits,span)));
  onProgress?.(1);
  return shots;
}
