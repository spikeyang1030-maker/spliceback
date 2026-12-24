import { STRIDE, type Clip, type Edit, type Track } from "./types.ts";
import { validateEdit } from "./timing.ts";

// Compare cell means, so a small logo or subtitle cannot outweigh most of
// the picture. These distances are in 8-bit RGB units, not probabilities.
function difference(track: Track, left: number, right: number) {
  let sum = 0;
  const a = left * STRIDE, b = right * STRIDE;
  for (let i = 0; i < STRIDE; i++) sum += Math.abs(track.pixels[a+i] - track.pixels[b+i]);
  return sum / STRIDE;
}

// A jump within one setup can be small overall. Compare each channel's
// ranges across three frames on each side. Overlapping ranges provide no
// evidence. Require a broad change, with some cells changing by more
// than the variation inside both windows (e.g. fast clouds at night).
function persistentChange(track: Track, at: number) {
  if (at<3 || at+2>=track.frameCount) return false;
  const p=track.pixels;
  let changed=0, distinct=0;
  for (let cell=0;cell<STRIDE;cell+=3) {
    let gap=0, variation=0;
    for (let c=0;c<3;c++) {
      const k=at*STRIDE+cell+c;
      const a=p[k-3*STRIDE], b=p[k-2*STRIDE], d=p[k-STRIDE];
      const x=p[k], y=p[k+STRIDE], z=p[k+2*STRIDE];
      const lo=Math.min(a,b,d), hi=Math.max(a,b,d), nextLo=Math.min(x,y,z), nextHi=Math.max(x,y,z);
      gap+=Math.max(0,lo-nextHi,nextLo-hi);
      variation+=hi-lo+nextHi-nextLo;
    }
    if (gap>3*4) changed++;
    if (gap>3*4+variation) distinct++;
  }
  const cells=STRIDE/3;
  return changed>=cells/2 && distinct>=cells/8;
}

/** The first frame of each new shot. A single movie provides no evidence
 * about source handles, file identities, or cuts between similar pictures. */
export function detectCuts(track: Track) {
  const count = track.frameCount;
  if (track.pixels.length !== count * STRIDE) throw new Error("DATA");
  const delta = new Float32Array(count);
  for (let i = 1; i < count; i++) delta[i] = difference(track,i-1,i);

  const cuts: number[] = [], suggestions: number[] = [];
  for (let i = 2; i < count-1; i++) {
    const jump = delta[i];
    if (jump < 9 || jump < 1.8 * Math.max(delta[i-1],delta[i+1])) continue;
    // Compare with ordinary motion on both sides. Don't learn a high
    // threshold on a still shot from the candidate transition itself.
    const around = [];
    for (let j=Math.max(1,i-5); j<=Math.min(count-1,i+5); j++) {
      if (j !== i) around.push(delta[j]);
    }
    around.sort((a,b)=>a-b);
    const strong = jump >= 12 + 2 * around[(around.length-1)>>1];
    if (!strong && !persistentChange(track,i)) continue;
    // A flash can contain a large step on each side but return to the
    // same image. Withhold both suggestions for a one- or two-frame return.
    if (difference(track,i-2,i) < jump*.5 || difference(track,i-1,i+1) < jump*.5 ||
        i>=3 && difference(track,i-3,i) < jump*.5 ||
        i+2<count && difference(track,i-1,i+2) < jump*.5) continue;
    // A questionable cut must never change the exported timeline by itself.
    (strong ? cuts : suggestions).push(i);
  }
  return {cuts,suggestions};
}

/** Every piece still points into the original export, on its own clock.
 * No imaginary camera file, handles, or synthetic similarity scores. */
export function splitMovie(reference: Clip, cuts: readonly number[], order?: readonly number[]): Edit {
  const edit: Edit = {
    reference, sources: [], splitOnly: true,
    ...(order === undefined ? {} : {splitOrder: [...order]}),
    segments: [...cuts,reference.frameCount].map((end,i)=>({
      start: i ? cuts[i-1] : 0, end, status: "kept", match: null, alternatives: [],
    })),
  };
  validateEdit(edit);
  return edit;
}
