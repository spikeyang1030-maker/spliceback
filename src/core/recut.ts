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
  const edit: Edit = {
    reference: { ...original.reference, frameCount: cursor },
    sources: original.sources.map(s => ({ ...s })),
    segments,
  };
  if (original.portrait) edit.portrait = true;
  return edit;
}

/** Use only the takes linked on the timeline, including after a manual reassignment. */
export function mp4Limit(edit: Edit) {
  const {fps,frameCount}=edit.reference;
  if (frameCount>7200 || frameCount>120*fps || fps>60) return "RENDER_LIMIT";
  const sources = new Map(edit.sources.map(s=>[s.id,s]));
  const first = sources.get(edit.segments[0]?.match?.sourceId ?? "");
  if (!first || first.width%2 || first.height%2 || first.width*first.height>1920*1080) return "RENDER_SIZE";
  for (const shot of edit.segments) {
    const s = shot.match && sources.get(shot.match.sourceId);
    if (!s || s.width!==first.width || s.height!==first.height) return "RENDER_SIZE";
  }
  return "";
}
