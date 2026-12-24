import { MAX_ALTERNATIVES } from "./review.ts";
import type { View } from "./crop-search.ts";
import { agreement, windowAgreement } from './detail.ts';
import { GRID_W, STRIDE, type Candidate, type Track, type Segment } from './types.ts';

// In a horizontal pan a crop shift can compensate for the wrong frame.
// Look for time derivatives aligned with horizontal image gradients.
function panConflict(ref: Uint8Array, src: Uint8Array, t: number, s: number, n: number): boolean {
  let xx = 0, tt = 0, xt = 0;
  for (let i = (t+1)*STRIDE; i < (t+n-1)*STRIDE; i += 3) {
    const col = i/3 % GRID_W;
    if (col===0 || col===GRID_W-1) continue;
    for (let k=i; k<i+3; k++) {
      const x = ref[k+3]-ref[k-3], dt = ref[k+STRIDE]-ref[k-STRIDE];
      xx += x*x;
      tt += dt*dt;
      xt += x*dt;
    }
  }
  if (!xx || !tt || Math.abs(xt) < .4*Math.sqrt(xx*tt)) return false;

  let aa = 0, bb = 0, ab = 0;
  for (let i=(t+1)*STRIDE, j=(s+1)*STRIDE; i<(t+n)*STRIDE; i++,j++) {
    const a = ref[i]-ref[i-STRIDE], b = src[j]-src[j-STRIDE];
    aa += a*a;
    bb += b*b;
    ab += a*b;
  }
  return !(aa && bb && ab >= .75*Math.sqrt(aa*bb));
}

// Only for automatic results in crop mode, before mapping to real source ids.
function verifiedCrop(ref: Track, src: Track, shot: Segment): boolean {
  const {start, end, match, alternatives} = shot;
  const n = end-start;
  if (!match || match.sourceId!==src.id || !ref.detail || !src.detail || n<16 || match.score<.90) return false;
  const tolerance = .01 + .02*32*(1-match.score);
  if (alternatives.some(alt=>32*(alt.score-match.score) > tolerance)) return false;
  const pos = match.sourceStart;
  const score = agreement(ref.detail,src.detail,start,n,pos);
  if (score<.25 || (score<.85 && panConflict(ref.pixels,src.pixels,start,pos,n))) return false;
  const first = Math.max(0,pos-64), last=Math.min(src.frameCount-n,pos+64);
  for (let i=first; i<=last; i++) {
    if (i!==pos && score-agreement(ref.detail,src.detail,start,n,i)<.04) return false;
  }
  return windowAgreement(ref.detail,src.detail,start,n,pos);
}

// The matcher treats each horizontal framing as a different view. Only
// real file IDs may leave this pass. Keep one hint per real file and time.
export function sourcePlacements(reference: Track, views: View[], results: Segment[]): Segment[] {
  const byId = new Map(views.map(v=>[v.id,v]));
  function original(candidate: Candidate) {
    const { original:sourceId, cropX } = byId.get(candidate.sourceId)!;
    return {...candidate,sourceId,cropX};
  }
  return results.map(shot=>{
    const accepted = shot.match && verifiedCrop(reference,byId.get(shot.match.sourceId)!,shot);
    const options = shot.match ? [shot.match,...shot.alternatives] : shot.alternatives;
    const distinct: Candidate[] = [];
    for (const c of options) {
      const next = original(c);
      if (!distinct.some(a=>a.sourceId===next.sourceId && a.sourceStart===next.sourceStart)) distinct.push(next);
    }
    const match = accepted ? distinct.shift()! : null;
    return {start:shot.start,end:shot.end, match, alternatives:distinct.slice(0,MAX_ALTERNATIVES),
      status:match ? "matched" : distinct.length ? "ambiguous" : "missing"};
  });
}
