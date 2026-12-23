import { MAX_ALTERNATIVES } from "./review.ts";
import { validateEdit } from "./timing.ts";
import type { Candidate, Edit, Segment } from "./types.ts";

export interface Join {
  parts: Segment[];
  match: Candidate;
}

function singleSource(part: Segment): string | undefined {
  if (part.status !== "ambiguous" || part.match || part.start < 0 ||
      !Number.isSafeInteger(part.start) || !Number.isSafeInteger(part.end)) return;
  const {alternatives} = part;
  if (alternatives.length && alternatives.every(c => !c.manual && c.sourceId === alternatives[0].sourceId)) {
    return alternatives[0].sourceId;
  }
}

/** Never carve a convenient pair out of a longer conflicting sequence. */
export function joinGroups(shots: Segment[]): Segment[][] {
  const groups: Segment[][] = [];
  for (let i = 0; i < shots.length;) {
    const id = singleSource(shots[i]);
    const first = i++;
    if (!id) continue;
    while (i < shots.length && singleSource(shots[i]) === id) i++;
    if (i - first < 2 || shots[i-1].end - shots[first].start < 16) continue;
    const mentions = (s?:Segment) => s?.match ? s.match.sourceId === id :
      s?.alternatives.some(c => c.sourceId === id);
    if (mentions(shots[first-1]) || mentions(shots[i])) continue;
    const parts = shots.slice(first,i);
    if (parts.every((s,k) => s.end - s.start >= 5 && (!k || parts[k-1].end === s.start))) groups.push(parts);
  }
  return groups;
}

// A placement must follow the same source frames across every removed cut.
function alternatives(parts: Segment[], match: Candidate): Candidate[] {
  const start = parts[0].start;
  const duration = parts[parts.length - 1].end - start;
  const starts = new Set(parts[0].alternatives.map(c => c.sourceStart));
  starts.delete(match.sourceStart);
  return [...starts].flatMap(sourceStart => {
    const offset = sourceStart - start;
    let total = 0;
    for (const part of parts) {
      const candidate = part.alternatives.find(c => c.sourceStart === part.start + offset);
      if (!candidate) return [];
      total += candidate.score * (part.end - part.start);
    }
    return [{ sourceId: match.sourceId, sourceStart, score: total / duration }];
  }).sort((a, b) => b.score - a.score || a.sourceStart - b.sourceStart).slice(0, MAX_ALTERNATIVES);
}

/** Apply a confirmed motion proposal only to the exact shots that were analyzed. */
export function joinShots(edit: Edit, { parts, match }: Join): Edit {
  const index = edit.segments.indexOf(parts[0]);
  if (parts.length < 2 || index < 0) throw new RangeError("Invalid join");
  if (match.manual || !Number.isFinite(match.score) || match.score <= 0 || match.score > 1) {
    throw new RangeError("Invalid join match");
  }
  for (const [i, part] of parts.entries()) {
    if (edit.segments[index + i] !== part) throw new RangeError("Stale join");
    if (part.status !== "ambiguous" || !part.alternatives.length ||
        part.alternatives.some(c => c.manual || c.sourceId !== match.sourceId)) {
      throw new RangeError("Ineligible shot");
    }
  }
  // Check internal boundaries before they disappear from the timeline.
  validateEdit(edit);
  const joined: Segment = {
    start: parts[0].start, end: parts[parts.length - 1].end, status: "matched",
    match: { sourceId: match.sourceId, sourceStart: match.sourceStart, score: match.score },
    alternatives: alternatives(parts, match),
  };
  const segments = edit.segments.slice();
  segments.splice(index, parts.length, joined);
  const result = { ...edit, segments };
  validateEdit(result);
  return result;
}
