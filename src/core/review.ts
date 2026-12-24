import type { Candidate, Edit, Segment } from "./types.ts";
import { validateEdit } from "./timing.ts";

export const MAX_ALTERNATIVES = 8;

export function needsReview(shot: Segment): boolean {
  return shot.status === "ambiguous" || shot.status === "missing";
}

export function reviewCounts(segments: Segment[]) {
  const pending = segments.filter(needsReview).length;
  const kept = segments.filter(s => s.status === "kept").length;
  return { pending, kept, linked: segments.length - pending - kept };
}

/** Every revision shares the clip metadata and untouched segments with its parent. */
export function replace(edit: Edit, index: number, ...shots: Segment[]): Edit {
  if (!edit.segments[index]) throw new RangeError("Invalid shot");
  const segments = edit.segments.slice();
  segments.splice(index, 1, ...shots);
  const result = { ...edit, segments };
  validateEdit(result);
  return result;
}

/** Offset and length are relative to the candidate's current shot. */
export function sliceCandidate(candidate: Candidate, offset: number, length: number): Candidate {
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length) || length < 1 ||
      (candidate.cropPath && offset + length > candidate.cropPath.length)) throw new RangeError("Outside shot");
  const result = { ...candidate, sourceStart: candidate.sourceStart + offset };
  if (candidate.cropPath) result.cropPath = candidate.cropPath.slice(offset, offset + length);
  return result;
}

export function splitAt(edit: Edit, index: number, frame: number): Edit {
  const shot = edit.segments[index];
  if (!(frame > shot.start && frame < shot.end)) throw new RangeError("Outside shot");
  function piece(start: number, end: number): Segment {
    const trim = (c: Candidate) => sliceCandidate(c, start - shot.start, end - start);
    return { ...shot, start, end, match: shot.match && trim(shot.match), alternatives: shot.alternatives.map(trim) };
  }
  return replace(edit, index, piece(shot.start, frame), piece(frame, shot.end));
}

export function assign(edit: Edit, index: number, match: Candidate | null): Edit {
  const segment = edit.segments[index];
  if (segment.match === match && !needsReview(segment)) return edit;
  // Keep the last placement, including a manual trim, available for relinking.
  if (!match) {
    const alternatives = segment.match ? [segment.match, ...segment.alternatives].slice(0, MAX_ALTERNATIVES) : segment.alternatives;
    return replace(edit, index, { ...segment, match, alternatives, status: "kept" });
  }
  const alternatives = [segment.match, ...segment.alternatives].filter((c): c is Candidate => {
    if (!c) return false;
    const same = c.sourceId === match.sourceId && c.sourceStart === match.sourceStart;
    // A moving crop can share its timing with an automatic, fixed crop.
    if (c.cropPath) return !(same && match.cropPath);
    return !c.manual && !(same && !match.manual);
  }).slice(0, MAX_ALTERNATIVES);
  return replace(edit, index, { ...segment, match, alternatives, status: "matched" });
}
