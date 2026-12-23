import type { Candidate, Segment, Track } from "./types.ts";
import { DETAIL_RADIUS, refineTiming } from "./detail.ts";

/** All near ties are needed for the proximity check, even those outside the UI shortlist. */
export interface Reviewed extends Segment {
  competitors?: Candidate[];
  staticFit?: boolean;
}

function closeJump(shot: Reviewed, neighbor?: Reviewed) {
  if (!neighbor) return false;
  const adjacent = neighbor.competitors ?? (neighbor.match ? [neighbor.match] : []);
  return shot.competitors!.some(c => adjacent.some(other => {
    if (c.sourceId !== other.sourceId) return false;
    const delta = (c.sourceStart - shot.start) - (other.sourceStart - neighbor.start);
    return Math.abs(delta) <= DETAIL_RADIUS;
  }));
}

export function resolveProxies(timeline: Reviewed[], reference: Track, sources: Track[]): Segment[] {
  const byId = new Map(sources.map(src => [src.id,src]));
  return timeline.map((shot,index) => {
    const { competitors, staticFit, ...segment } = shot;
    if (!reference.detail || staticFit || segment.status !== "ambiguous" ||
        !competitors || competitors.length < 2) return segment;
    const src = byId.get(competitors[0].sourceId);
    if (!src?.detail || (src.width === reference.width && src.height === reference.height) ||
        competitors.some(c => c.sourceId !== src.id)) return segment;
    // If a nearby jump may have been placed a frame too early or late, a
    // strong timing result inside the shot cannot resolve the boundary.
    if (closeJump(shot,timeline[index-1]) || closeJump(shot,timeline[index+1])) return segment;
    const pos = refineTiming(reference.detail, src.detail, shot.start, shot.end,
      competitors.map(c => c.sourceStart));
    const match = competitors.find(c => c.sourceStart === pos);
    if (!match) return segment;
    return { ...segment, status:"matched", match, alternatives:competitors.filter(c => c !== match).slice(0,3) };
  });
}
