import type { AudioAnchor } from "./audio-index.ts";
import type { Clip, Edit, Segment } from "./types.ts";
import { validateEdit } from "./timing.ts";

// Guide audio uses 8,000 samples per second. Round only when building the video track.
const RATE = 8000;
const BLOCK = 40; // 5 ms
const WINDOW = 960; // half of a correlation window
const MAX_BRIDGE = RATE * 1.2;

type Run = {
  first: number;
  last: number;
  offset: number;
  count: number;
  score: number;
};

function runs(hits: readonly AudioAnchor[]): Run[] {
  const found: Run[] = [];
  for (const hit of hits) {
    if (hit.ambiguous) continue;
    const prev = found.at(-1);
    if (prev && hit.at - prev.last < MAX_BRIDGE && Math.abs(prev.offset - hit.offset) <= 2) {
      prev.last = hit.at;
      prev.count++;
      prev.score += hit.score;
    } else {
      found.push({first:hit.at, last:hit.at, offset:hit.offset, count:1, score:hit.score});
    }
  }
  // A single coincident window is weak evidence. Retain it as a suggestion
  // only if the surrounding offsets also point to chronological deletions.
  return found.filter((r, i) => r.count >= 2 || (r.score >= .90 && i > 0 && i+1 < found.length &&
    found[i-1].offset + 160 < r.offset && r.offset + 160 < found[i+1].offset));
}

function fit(source: Float32Array, mix: Float32Array, start: number, end: number, offset: number) {
  let xx = 0, yy = 0, xy = 0;
  for (let i = Math.max(0, start, -offset); i < Math.min(end, mix.length, source.length-offset); i++) {
    const x = source[i+offset], y = mix[i];
    xx += x*x;
    yy += y*y;
    xy += x*y;
  }
  return {xx, yy, xy};
}

// Extend to the edge of the last supported block. A long span with no
// evidence must not inherit the location of the preceding sentence.
function reach(source: Float32Array, mix: Float32Array, run: Run, limit: number, sign: 1 | -1) {
  // Even the centre of a strong 240 ms match can fall on the wrong side
  // of a cut. Check the last half-window again in short blocks.
  const overlap = Math.min(WINDOW,Math.floor((run.last - run.first)/2));
  const edge = (sign === 1 ? run.last : run.first) - sign*overlap;
  const n = Math.min(4800+overlap, Math.abs(limit-edge));
  const known = fit(source,mix,edge-WINDOW,edge+WINDOW,run.offset);
  const gain = known.xy / (known.xx+1e-10);
  let last = 0;
  for (let d = 0; d < n; d += 160) {
    const next = Math.min(d+160,n);
    const a = edge + sign*d, b = edge + sign*next;
    const {xx,yy,xy} = fit(source,mix,Math.min(a,b),Math.max(a,b),run.offset);
    // A tone may correlate briefly with a vowel. The level change should
    // also be consistent with the part already aligned.
    if (xy > .68*Math.sqrt(xx*yy) && yy > (next-d)*.001**2 &&
        xy > gain*xx*.45 && xy < gain*xx*1.8) last = next;
    if (next-last >= WINDOW) break;
  }
  // Keep quiet handles only when the mix itself is quiet. An inserted
  // sting without a camera match should be left uncovered.
  let extent = last;
  while (extent < n && extent-last < 640) {
    const next = Math.min(extent+80,n);
    const a = edge+sign*extent, b = edge+sign*next;
    let power = 0;
    for (let i=Math.min(a,b);i<Math.max(a,b);i++) power += mix[i]**2;
    if (power > (next-extent)*.002**2) break;
    extent = next;
  }
  return edge + sign*extent;
}

function splice(source: Float32Array, mix: Float32Array, left: Run, right: Run) {
  const lo = Math.max(0, left.last-WINDOW, -left.offset, -right.offset);
  const hi = Math.min(mix.length, right.first+WINDOW, source.length-left.offset, source.length-right.offset);
  if (hi-lo < BLOCK) return null;
  function gain(at: number, offset: number) {
    const {xx,xy} = fit(source,mix,at-WINDOW,at+WINDOW,offset);
    return xy / (xx + 1e-10);
  }
  const a = gain(left.last,left.offset), b = gain(right.first,right.offset);
  function loss(at: number, offset: number, scale: number) {
    let sum = 0;
    for (let i=at;i<at+BLOCK;i++) {
      const delta = mix[i] - scale*source[i+offset];
      sum += delta*delta;
    }
    return Math.log(sum/BLOCK + .00015**2);
  }
  // The best cut minimizes left residuals before it plus right residuals
  // after it. Clip the influence of a transient such as a plosive.
  const scores = [0];
  let best = 0;
  for (let at=lo; at+BLOCK<=hi; at+=BLOCK) {
    const delta = loss(at,right.offset,b) - loss(at,left.offset,a);
    scores.push(scores[scores.length-1] + Math.max(-3,Math.min(3,delta)));
    if (scores[scores.length-1] > scores[best]) best = scores.length-1;
  }
  let first = best, last = best;
  for (let i=0; i<scores.length; i++) {
    if (scores[i] > scores[best]-3) {
      first = Math.min(i,first);
      last = Math.max(i,last);
    }
  }
  const plateau = (last-first)*BLOCK;
  const cut = lo + BLOCK*(plateau >= 160 && plateau <= 800 ? Math.round((first+last)/2) : best);
  if (cut <= left.first || cut >= right.last) return null;
  // A replacement intro, an advertisement or a third short shot can
  // invalidate both offsets. Do not bridge a run of unrelated sound.
  for (const [edge,offset] of [[Math.min(cut,left.last),left.offset],[Math.max(cut,right.first),right.offset]]) {
    let unexplained = 0;
    for (let p = Math.min(edge,cut); p+320<=Math.max(edge,cut); p+=320) {
      const {xx,yy,xy} = fit(source,mix,p,p+320,offset);
      if (Math.max(.36*xx,yy) > 320*.015**2 && xy < .45*Math.sqrt(xx*yy)) unexplained++;
      else unexplained = 0;
      if (unexplained >= 2) return null;
    }
  }
  const uncertain = plateau > 640 || right.first - left.last > RATE;
  return { cut, lower: uncertain ? Math.min(cut,lo+first*BLOCK) : cut,
    upper: uncertain ? Math.max(cut,lo+last*BLOCK) : cut };
}

/** Align one finished audio file with the camera's guide track. Unresolved
 * spans have no video. Preserve the audio clock through every gap. */
export function audioEdit(camera: Clip, filename: string, source: Float32Array, mix: Float32Array,
                          anchors: readonly AudioAnchor[], duration = mix.length / RATE): Edit {
  const frame = (sample: number) => Math.round(sample * camera.fps / RATE);
  // The analysis grid rounds a sub-sample tail. Compute the project length
  // from the original audio duration to avoid a phantom frame at 24 fps.
  if (Math.abs(duration * RATE - mix.length) > .501) throw new Error("DATA");
  const length = Math.ceil(duration * camera.fps - 1e-8);
  const reference = {...camera, id:"mix", name:filename, frameCount:length};
  const segments: Segment[] = [];
  const groups = runs(anchors);
  let cursor = 0;
  function gap(end: number) {
    if (end > cursor) segments.push({start:cursor,end,status:"missing",match:null,alternatives:[]});
    cursor = Math.max(cursor,end);
  }
  let from = 0;
  for (let i=0;i<groups.length;i++) {
    const r = groups[i], next = groups[i+1];
    const boundary = next && next.first-r.last < MAX_BRIDGE && Math.abs(next.offset-r.offset)>2
      ? splice(source,mix,r,next) : null;
    if (i === 0) from = reach(source,mix,r,0,-1);
    const until = boundary?.lower ?? reach(source,mix,r,next ? Math.floor((r.last+next.first)/2) : mix.length,1);
    const offset = frame(r.offset);
    const start = Math.max(cursor,frame(from),-offset);
    const end = Math.min(until === mix.length ? length : frame(until),camera.frameCount-offset);
    if (end > start) {
      gap(start);
      const candidate = {sourceId:camera.id,sourceStart:start+offset,score:Math.min(1,r.score/r.count)};
      const uncertain = r.count === 1;
      // Small clock differences can split an audio run without changing any
      // video frames. Join only during analysis, before the user can cut.
      const last = segments.at(-1);
      if (!uncertain && last?.match && last.end === start &&
          last.match.sourceId === candidate.sourceId && last.match.sourceStart-last.start === offset) {
        last.end = end;
        last.match.score = Math.min(last.match.score,candidate.score);
      } else {
        segments.push({start,end,status:uncertain ? "ambiguous" : "matched",
          match:uncertain ? null : candidate, alternatives:uncertain ? [candidate] : []});
      }
      cursor = end;
    }
    if (next) {
      from = boundary?.upper ?? reach(source,mix,next,Math.ceil((r.last+next.first)/2),-1);
    }
  }
  gap(length);
  const edit = {reference,sources:[camera],segments};
  validateEdit(edit);
  return edit;
}
