import type { Adjustment } from "./recut.ts";
import type { Edit } from "./types.ts";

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
    if (target?.start === shot.start && target.end === shot.end &&
        shot.match && target.match && shot.match.sourceId === target.match.sourceId &&
        shot.match.sourceStart === target.match.sourceStart) {
      carried[j] = { before, after };
    } else {
      dropped++;
    }
  }
  return { changes: carried, dropped };
}
