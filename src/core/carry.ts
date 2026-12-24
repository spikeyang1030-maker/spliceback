import type { Adjustment } from "./recut.ts";
import type { Edit, Segment } from "./types.ts";

function samePlacement(shot: Segment, target: Segment | undefined) {
  return target?.start === shot.start && target.end === shot.end &&
    !!shot.match && !!target.match && shot.match.sourceId === target.match.sourceId &&
    shot.match.sourceStart === target.match.sourceStart;
}

interface TrimState {
  edit: Edit;
  trims?: Adjustment[];
}

/** Undo can restore a review while its trims still refer to a shorter, joined
 * timeline. Compare only trimmed placements, in reference-frame order. */
export function adjustmentsChanged(saved: TrimState, current: TrimState): boolean {
  const previous = saved.trims ?? [], next = current.trims ?? [];
  let i = 0, j = 0;
  while (i < previous.length || j < next.length) {
    const a = previous[i], b = next[j];
    if (a && !a.before && !a.after) { i++; continue; }
    if (b && !b.before && !b.after) { j++; continue; }
    if (!a || !b || a.before !== b.before || a.after !== b.after ||
        !samePlacement(saved.edit.segments[i], current.edit.segments[j])) return true;
    i++;
    j++;
  }
  return false;
}

/** Carry trims between unchanged placements in two reviews of the same media. */
export function carryAdjustments(previous: Edit, changes: Adjustment[], next: Edit): {
  changes: Adjustment[];
  dropped: number;
} {
  const carried = next.segments.map(() => ({ before: 0, after: 0 }));
  let dropped = 0;
  let j = 0;
  for (const [i, shot] of previous.segments.entries()) {
    const { before, after } = changes[i];
    if (!before && !after) continue;

    // Both reviews are ordered by reference frame, even after a split or merge.
    while (j < next.segments.length && next.segments[j].start < shot.start) j++;
    const target = next.segments[j];
    if (samePlacement(shot, target)) {
      carried[j] = { before, after };
    } else {
      dropped++;
    }
  }
  return { changes: carried, dropped };
}
