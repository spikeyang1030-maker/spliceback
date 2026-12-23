import type { Candidate, Edit, Segment } from "./types.ts";
import { validateEdit } from "./timing.ts";

/** Every revision shares the clip metadata and untouched segments with its parent. */
export function replace(edit: Edit, index: number, ...shots: Segment[]): Edit {
  if (!edit.segments[index]) throw new RangeError("Invalid shot");
  const segments = edit.segments.slice();
  segments.splice(index, 1, ...shots);
  const result = { ...edit, segments };
  validateEdit(result);
  return result;
}

export function splitAt(edit: Edit, index: number, frame: number): Edit {
  const shot = edit.segments[index];
  if (!(frame > shot.start && frame < shot.end)) throw new RangeError("Outside shot");
  const trim = (c: Candidate) => ({ ...c, sourceStart: c.sourceStart + frame - shot.start });
  return replace(edit, index, { ...shot, end: frame }, {
    ...shot, start: frame, match: shot.match && trim(shot.match), alternatives: shot.alternatives.map(trim),
  });
}

export function assign(edit: Edit, index: number, match: Candidate | null): Edit {
  const segment = edit.segments[index];
  const alternatives = [segment.match, ...segment.alternatives].filter(
    (c): c is Candidate => !!c && !c.manual &&
      !(match && c.sourceId === match.sourceId && c.sourceStart === match.sourceStart && !match.manual)
  );
  return replace(edit, index, { ...segment, match, alternatives,
    status: match ? "matched" : alternatives.length ? "ambiguous" : "missing" });
}
