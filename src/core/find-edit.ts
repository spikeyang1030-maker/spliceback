import { indexFrames } from "./frame-index.ts";
import { continuityScore } from "./match.ts";
import { STRIDE, type Track } from "./types.ts";

export interface EditHint {
  index: number;
  fps: number;
  support: {source:number, frames:number, at:number}[];
}

// This is a hint for the person picking a file. The normal shot matcher
// still runs on the user's choice. Filenames and file order have no weight.
const BLOCK = 12;

function motion(track: Track, frame: number) {
  const start = frame * STRIDE;
  let delta = 0;
  for (let i = start; i < start+STRIDE; i++) {
    delta += Math.abs(track.pixels[i] - track.pixels[i+(BLOCK-1)*STRIDE]);
  }
  return delta / STRIDE;
}

// Two encodes of one edit can both match a camera original. Their
// alternating votes must not make that original look like a compilation.
// Check aligned spans directly, independent of the approximate search.
function sameCut(a:Track,b:Track) {
  const length = Math.min(a.frameCount,b.frameCount);
  if (length<BLOCK || length<.9*Math.max(a.frameCount,b.frameCount)) return false;
  const count = Math.min(9,Math.floor(length/BLOCK));
  let matches=0;
  for (let i=0;i<count;i++) {
    const start=Math.floor((i+.5)*length/count)-BLOCK/2;
    if ((continuityScore(a,b,start,start+BLOCK,start)??0)>=.86) matches++;
  }
  return matches>=.75*count;
}

export function findEdit(tracks: Track[], progress: (n:number)=>void = ()=>{}): EditHint | undefined {
  if (tracks.length < 3 || tracks.some(t=>t.fps !== tracks[0].fps)) return;
  // Build once for the whole set. Never let a hit in the query file
  // explain its own frames. Each block can vote for at most one other file.
  const nearest = indexFrames(tracks,p=>progress(p*.25));
  const total = tracks.reduce((sum,t)=>sum+t.frameCount,0);
  let processed = 0;
  let hint: EditHint | undefined;
  for (const [index,ref] of tracks.entries()) {
    const covered = new Map<number,{frames:number,at:number}>();
    const contained = new Set<number>();
    const tested = new Map<number,Set<number>>();
    for (let start=0;start+BLOCK<=ref.frameCount;start+=BLOCK) {
      if (start%480===0) progress(.25+.75*(processed+start)/total);
      const change = motion(ref,start);
      if (change < 1) continue;
      let owner: number | undefined;
      for (const {source,frame,overflow} of nearest(ref,start+BLOCK/2,index)) {
        if (overflow || source===index || source===owner) continue;
        const other = tracks[source];
        const pos = frame-BLOCK/2;
        const score = continuityScore(ref,other,start,start+BLOCK,pos);
        if (score===null || score<.86 || motion(other,pos)<1) continue;
        // Do not infer that a long original is an edit assembled from
        // two shorter extracts of that same original. Test an actual
        // placement, not total votes, which may reuse the same frames.
        const at = start-pos;
        if (at>=0 && at+other.frameCount<=ref.frameCount && !contained.has(source)) {
          const offsets = tested.get(source) ?? new Set<number>();
          if (offsets.size<3 && !offsets.has(at)) {
            offsets.add(at);
            tested.set(source,offsets);
            if ((continuityScore(other,ref,0,other.frameCount,at)??0)>=.86) contained.add(source);
          }
        }
        // A second plausible origin makes this block uninformative.
        if (owner!==undefined) { owner=undefined; break; }
        owner=source;
      }
      if (owner!==undefined) {
        const hit = covered.get(owner) ?? {frames:0,at:start+BLOCK/2};
        hit.frames+=BLOCK;
        covered.set(owner,hit);
      }
    }
    processed+=ref.frameCount;
    const support = Array.from(covered,([source,hit])=>({source,...hit})).filter(({source,frames})=>
      frames>=2*BLOCK && !contained.has(source));
    // Prefer to abstain on single-source edits, uncut material with copies,
    // or competing compilations. This is not an estimate of match accuracy.
    if (support.length<2 || support.reduce((n,hit)=>n+hit.frames,0)<ref.frameCount*.5) continue;
    if (tracks.some((t,i)=>i!==index && sameCut(ref,t))) continue;
    if (support.some(({source},i)=>support.slice(i+1).some(other=>sameCut(tracks[source],tracks[other.source])))) continue;
    if (hint) return;
    hint = {index,fps:ref.fps,support};
  }
  progress(1);
  return hint;
}
