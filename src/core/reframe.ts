import { cropWidth } from "./portrait-geometry.ts";
import { validateEdit } from "./timing.ts";
import type { Edit } from "./types.ts";

/** Zero-based frame within the shot, left edge in displayed source pixels. */
export type Keys = ReadonlyMap<number,number>;

/** Hold the first and last keys to the edges. Interpolate at full precision
 * before rounding, including when the camera moves to the left. */
export function panPath(keys: Keys, length: number, right: number) {
  if (!keys.size || !Number.isSafeInteger(length) || length<1 ||
      !Number.isSafeInteger(right) || right<0) throw new Error("DATA");
  const points = [...keys].sort(([a],[b])=>a-b);
  for (const [frame,x] of points) {
    if (!Number.isInteger(frame) || frame<0 || frame>=length ||
        !Number.isInteger(x) || x<0 || x>right) throw new Error("DATA");
  }
  let i = 0;
  return Array.from({length},(_,frame)=>{
    while (points[i+1] && points[i+1][0]<=frame) i++;
    const [a,x] = points[i];
    if (frame<=a || !points[i+1]) return x;
    const [b,y] = points[i+1];
    return Math.round(((b-frame)*x+(frame-a)*y)/(b-a));
  });
}

/** Export a separate cut. An intentional pan must never be mistaken for a
 * recovered camera path when opening the comparison viewer or a saved review. */
export function reframe(edit: Edit, changes: ReadonlyMap<number,Keys>): Edit {
  const segments = edit.segments.slice();
  for (const [index,keys] of changes) {
    const shot = segments[index], match = shot?.match;
    if (!match || !Number.isInteger(index) || (match.cropX===undefined && !match.cropPath))
      throw new Error("DATA");
    const {sourceId,sourceStart} = match;
    const source = edit.sources.find(s=>s.id===sourceId);
    if (!source) throw new Error("DATA");
    const right = source.width-cropWidth(source.height);
    const cropPath = panPath(keys,shot.end-shot.start,right);
    segments[index] = {...shot,match:{sourceId,sourceStart,cropPath,manual:true,score:0}};
  }
  const result = {...edit,segments};
  validateEdit(result);
  return result;
}
