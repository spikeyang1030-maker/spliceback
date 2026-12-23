import { agreement, DETAIL_STRIDE, windowAgreement } from "./detail.ts";
import { continuityScore } from "./match.ts";
import { joinGroups, type Join } from "./join.ts";
import { STRIDE, type Segment, type Track } from "./types.ts";

export { joinGroups };

// Keep bad lengths out of the motion comparisons, including on a rescan.
function complete(track: Track): track is Track & {detail:Uint8Array} {
  return Number.isSafeInteger(track.frameCount) && track.frameCount > 0 &&
    track.detail?.length === track.frameCount * DETAIL_STRIDE &&
    track.pixels.length === track.frameCount * STRIDE;
}

// Ignore the incoming change at each start. Positions are absolute in the take.
// On long recordings also test every displayed rival beyond the search band.
function peak(ref: Uint8Array, src: Uint8Array, start: number, end: number,
              positions: number[], span: number, lead: number): number | null {
  const count = end - start;
  const last = src.length / DETAIL_STRIDE - count;
  if (last < 0) return null;
  const first = Math.max(0, Math.min(last - span + 1, positions[0] - Math.floor(span / 2)));
  const trials = new Set(positions);
  for (let i = first; i <= last && i < first + span; i++) trials.add(i);
  let best = -1, second = -1, winner = -1;
  for (const pos of trials) {
    const strength = agreement(ref,src,start,count,pos);
    if (strength > best) {
      second = best;
      best = strength;
      winner = pos;
    } else second = Math.max(second,strength);
  }
  return best >= 0.25 && best - second > lead ? winner : null;
}

function propose(parts: Segment[], ref: Track, src: Track, span: number): Join | null {
  if (!complete(ref) || !complete(src) || parts.at(-1)!.end > ref.frameCount) return null;
  let offset: number | undefined;
  for (const s of parts) {
    if (s.alternatives.some(c => !Number.isSafeInteger(c.sourceStart) || c.sourceStart < 0 ||
        c.sourceStart + s.end - s.start > src.frameCount)) return null;
    const winner = peak(ref.detail,src.detail,s.start,s.end,
      s.alternatives.map(c=>c.sourceStart),span,0);
    if (winner === null || (offset !== undefined && winner - s.start !== offset)) return null;
    offset = winner - s.start;
  }
  const start = parts[0].start, end = parts.at(-1)!.end;
  const pos = start + offset!;
  // A rival listed by a later part can be far beyond the search band.
  // Abstain if too many different offsets would make this pass unbounded.
  const positions = new Set([pos]);
  for (const s of parts) {
    for (const c of s.alternatives) {
      const from = c.sourceStart - s.start + start;
      if (from >= 0 && from + end - start <= src.frameCount) positions.add(from);
      if (positions.size > 64) return null;
    }
  }
  if (peak(ref.detail,src.detail,start,end,[...positions],span,0.04) !== pos) return null;
  // The full peak can hide a jump inside one of the individual fragments.
  if (!windowAgreement(ref.detail,src.detail,start,end-start,pos)) return null;
  const score = continuityScore(ref,src,start,end,pos);
  if (score === null) return null;
  return {parts, match:{sourceId:src.id, sourceStart:pos, score}};
}

/** Separate suggestions for a human decision. The export and original
 * match results must stay unchanged until the user accepts a preview. */
export function findJoins(shots: Segment[], reference: Track, sources: Track[]): Join[] {
  const tracks = new Map(sources.map(s=>[s.id,s]));
  const groups = joinGroups(shots);
  const frames = groups.reduce((n,g)=>n + g.at(-1)!.end - g[0].start,0);
  const span = Math.min(1024,Math.floor(3_000_000 / Math.max(1,frames)));
  const suggestions: Join[] = [];
  for (const group of groups) {
    const track = tracks.get(group[0].alternatives[0].sourceId);
    if (!track) continue;
    const join = propose(group,reference,track,span);
    if (join) suggestions.push(join);
  }
  return suggestions;
}
