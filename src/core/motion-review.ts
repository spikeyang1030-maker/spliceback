import { cropJump, MIN_RUN, type MotionPick } from "./motion-search.ts";
import type { Candidate, Edit, Segment } from "./types.ts";
import { needsReview, sliceCandidate } from "./review.ts";
import { cropWidth } from "./portrait-geometry.ts";
import { MAX_SHOTS } from "./session.ts";
import { validateEdit } from "./timing.ts";

export interface MotionOffer {
  start:number;
  end:number;
  match:Candidate;
  /** Number of unresolved pieces replaced by this single continuous shot. */
  parts:number;
}

/** Each proposal is one timeline decision. A run may cross unresolved cuts,
 * but never a frame the editor has linked or chosen to keep. */
export function motionOffers(edit:Edit, frames:(MotionPick|null)[]):MotionOffer[] {
  validateEdit(edit);
  if (!edit.portrait || frames.length!==edit.reference.frameCount) throw new Error("DATA");
  const clips=new Map(edit.sources.map(c=>[c.id,c]));
  const offers:MotionOffer[]=[];
  let current:MotionOffer|undefined, index=0;
  for (let i=0; i<frames.length; i++) {
    if (edit.segments[index].end===i) index++;
    const shot=edit.segments[index], p=frames[i];
    if (p===null || !needsReview(shot)) {
      current=undefined;
      continue;
    }
    const clip=clips.get(p?.sourceId);
    if (!clip || !Number.isInteger(p.sourceStart) || p.sourceStart<0 || p.sourceStart>=clip.frameCount ||
        !Number.isInteger(p.x) || p.x<0 || p.x>clip.width-cropWidth(clip.height)) throw new Error("DATA");
    if (!current || current.match.sourceId!==p.sourceId ||
        current.match.sourceStart+i-current.start!==p.sourceStart ||
        cropJump(current.match.cropPath!.at(-1)!,p.x,cropWidth(clip.height))) {
      current={start:i,end:i,parts:1,match:{sourceId:p.sourceId,sourceStart:p.sourceStart,
        manual:true,score:0,cropPath:[]}};
      offers.push(current);
    } else if (i===shot.start) current.parts++;
    current.end++;
    current.match.cropPath!.push(p.x);
  }
  // A protected shot can split an otherwise long result into tiny slivers.
  return offers.filter(o=>o.end-o.start>=MIN_RUN);
}

/** Reconstruct only the chosen ranges, retaining exact frame coverage and
 * untouched segment identities elsewhere. The entire change is one revision. */
export function applyMotion(edit:Edit, frames:(MotionPick|null)[], selected:ReadonlySet<number>, keepCuts=false):Edit {
  const chosen=motionOffers(edit,frames).filter((_,i)=>selected.has(i));
  if (chosen.length!==selected.size) throw new Error("DATA");
  if (!chosen.length) return edit;
  const segments:Segment[]=[];
  let cursor=0, index=0;
  function copyTo(end:number) {
    while (cursor<end) {
      const shot=edit.segments[index];
      const stop=Math.min(end,shot.end);
      if (cursor===shot.start && stop===shot.end) segments.push(shot);
      else {
        if (!needsReview(shot)) throw new Error("DATA");
        segments.push({...shot,start:cursor,end:stop,
          alternatives:shot.alternatives.map(c=>sliceCandidate(c,cursor-shot.start,stop-cursor))});
      }
      cursor=stop;
      if (cursor===shot.end) index++;
    }
  }
  for (const {start,end,match,parts} of chosen) {
    copyTo(start);
    // A former single-shot hint is still valid over a subset of its range.
    // A suggestion for just one fragment cannot describe the joined shot.
    while (cursor<end) {
      const shot=edit.segments[index];
      const stop=keepCuts ? Math.min(end,shot.end) : end;
      const alternatives=parts!==1 && !keepCuts ? [] :
        shot.alternatives.map(c=>sliceCandidate(c,cursor-shot.start,stop-cursor));
      segments.push({start:cursor,end:stop,match:sliceCandidate(match,cursor-start,stop-cursor),
        alternatives,status:"matched"});
      cursor=stop;
      while (index<edit.segments.length && edit.segments[index].end<=cursor) index++;
    }
  }
  copyTo(edit.reference.frameCount);
  if (segments.length>MAX_SHOTS) throw new Error("SESSION_LIMIT");
  const result={...edit,segments};
  validateEdit(result);
  return result;
}
