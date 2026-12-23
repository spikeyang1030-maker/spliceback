import { validateEdit } from "./timing.ts";
import type { Edit, Segment } from "./types.ts";

/** Signed frame counts relative to the recovered shot. Positive values add footage. */
export interface Adjustment {
  before: number;
  after: number;
}

/**
 * Build a picture-only timeline from confirmed sources. The reference now
 * describes the new sequence duration, so never save this as a review session
 * or attach the finished mix, even when the total duration is unchanged.
 */
export function recut(original: Edit, adjustments: readonly Adjustment[]): Edit {
  validateEdit(original);
  if (!Array.isArray(adjustments) || adjustments.length !== original.segments.length) {
    throw new Error("RECUT_ADJUSTMENT");
  }
  const lengths = new Map(original.sources.map(s => [s.id, s.frameCount]));
  let cursor = 0;
  const segments = original.segments.map((shot, i): Segment => {
    const { match } = shot;
    if (!match) throw new Error("RECUT_UNMATCHED");
    const change = adjustments[i];
    if (!change || !Number.isSafeInteger(change.before) || !Number.isSafeInteger(change.after)) {
      throw new Error("RECUT_ADJUSTMENT");
    }
    const { before, after } = change;
    const sourceStart = match.sourceStart - before;
    const sourceEnd = match.sourceStart + (shot.end - shot.start) + after;
    if (sourceStart < 0 || sourceEnd > lengths.get(match.sourceId)! || sourceStart >= sourceEnd) {
      throw new Error("RECUT_RANGE");
    }
    const start = cursor;
    cursor += sourceEnd - sourceStart;
    if (!Number.isSafeInteger(cursor)) throw new Error("RECUT_RANGE");
    return {
      start, end: cursor, status: "matched", alternatives: [],
      match: before || after ? { sourceId: match.sourceId, sourceStart, manual: true, score: 0 } : { ...match },
    };
  });
  return {
    reference: { ...original.reference, frameCount: cursor },
    sources: original.sources.map(s => ({ ...s })),
    segments,
  };
}
