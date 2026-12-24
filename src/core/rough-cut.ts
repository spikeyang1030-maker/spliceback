import { isPortrait, isWide } from "./portrait-geometry.ts";
import { movieLimit } from "./recut.ts";
import { validateEdit } from "./timing.ts";
import type { Clip, Edit } from "./types.ts";

/**
 * An explicit, partial 16:9 assembly. Only actual links determine the canvas.
 * Unsupported dimensions or duration can block a browser MP4 but leave MLT usable.
 * This does not change which shots are linked or the ordinary export defaults.
 */
export function roughCutPlan(edit: Edit) {
  if (!edit.portrait || !isPortrait(edit.reference.width, edit.reference.height)) return null;
  validateEdit(edit);
  const byId = new Map(edit.sources.map(s => [s.id, s]));
  let first: Clip | undefined;
  let wideFrames = 0;
  for (const {match, start, end} of edit.segments) {
    if (!match) continue;
    const take = byId.get(match.sourceId)!;
    first ??= take;
    if (first.width !== take.width || first.height !== take.height) return null;
    wideFrames += end-start;
  }
  const portraitFrames = edit.reference.frameCount - wideFrames;
  if (!first || !portraitFrames || !isWide(first.width, first.height)) return null;
  const {width, height} = first;
  return {width, height, wideFrames, portraitFrames, limit:movieLimit(edit.reference, first)};
}
