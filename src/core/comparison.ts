import { cropWidth, isPortrait, isUhd, isWide } from "./portrait-geometry.ts";
import { validateEdit } from "./timing.ts";
import type { Edit } from "./types.ts";

/** The export contains the selected pictures. Never expand a failed selection
 * to the whole timeline. Only an explicit null selects every shot. */
export function comparisonPlan(edit: Edit, index: number | null) {
  const {reference, sources} = edit;
  if (!edit.portrait || !isPortrait(reference.width,reference.height)) return null;
  if (index !== null && (!Number.isInteger(index) || !edit.segments[index])) return null;
  try { validateEdit(edit); } catch { return null; }
  const {fps} = reference;
  const segments = index === null ? edit.segments : [edit.segments[index]];
  const start = segments[0].start;
  const frameCount = segments[segments.length-1].end-start;
  if (frameCount > 30*fps || fps > 60 || reference.width*reference.height > 1920*1080) return null;
  const offsets: number[] = [], cuts: number[] = [];
  const byId = new Map(sources.map(s=>[s.id,s]));
  for (const {start:from,end,match} of segments) {
    if (!match) return null;
    const take = byId.get(match.sourceId);
    if (!take || !isWide(take.width,take.height) || (take.width > 1920 && !isUhd(take))) return null;
    const right = take.width - cropWidth(take.height);
    cuts.push(from-start);
    for (let i=0; i<end-from; i++) {
      const x = match.cropPath?.[i] ?? match.cropX;
      if (x === undefined || !Number.isInteger(x) || x < 0 || x > right) return null;
      offsets.push(Math.min(438, Math.round(640*x/take.width)));
    }
  }
  return {segments,start,frameCount,fps,offsets,cuts};
}
