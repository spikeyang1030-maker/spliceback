import { cropWidth, isPortrait, isWide } from "./portrait-geometry.ts";
import { validateEdit } from "./timing.ts";
import type { Edit } from "./types.ts";

/** Choose measured positions as linear keyframes, keeping both endpoints.
 * A line from i to j is admissible if its slope lies in the intersection
 * of the +/-1 source-pixel intervals for all intermediate frames. Find a
 * shortest path through those edges. Limit each lookahead to the longest
 * supported tracking run so an imported long track cannot take quadratic time. */
export function cropKeyframes(path: readonly number[]): number[] {
  if (!path.length) throw new Error("DATA");
  if (path.every(x => x === path[0])) return [0];
  const count = new Uint32Array(path.length).fill(path.length + 1);
  const prev = new Uint32Array(path.length);
  count[0] = 1;
  for (let i = 0; i < path.length-1; i++) {
    let low = -Infinity, high = Infinity;
    const stop = Math.min(path.length, i + 900);
    for (let j = i+1; j < stop; j++) {
      const dx = path[j]-path[i], dt = j-i;
      const slope = dx/dt;
      if (slope >= low && slope <= high && count[i]+1 < count[j]) {
        count[j] = count[i]+1;
        prev[j] = i;
      }
      low = Math.max(low, (dx-1)/dt);
      high = Math.min(high, (dx+1)/dt);
      if (low > high) break;
    }
  }
  const keys = [];
  for (let i = path.length-1; i > 0; i = prev[i]) keys.push(i);
  return [...keys, 0].reverse();
}

interface Framing {
  rect: string;
}

/** Unframed shots play from the finished edit. No guessed centre crop.
 * Shotcut uses filter-local frames for rect and source frames for in/out. */
export function portraitMltPlan(edit: Edit) {
  const {reference, sources, segments} = edit;
  // MLT's packed YUV affine path can skew rows for an odd project width.
  if (!edit.portrait || reference.width % 2 || !isPortrait(reference.width, reference.height)) return null;
  validateEdit(edit);
  const takes = new Map(sources.map(c => [c.id,c]));
  let moving = 0, fixed = 0, keyframes = 0, referenceFrames = 0;
  const shots = segments.map(({match:m,start,end}):Framing|null => {
    if (!m || (m.cropX === undefined && !m.cropPath)) {
      referenceFrames += end-start;
      return null;
    }
    const {width,height} = takes.get(m.sourceId)!;
    const crop = cropWidth(height);
    if (!isWide(width,height) || (m.cropX !== undefined &&
      (!Number.isSafeInteger(m.cropX) || m.cropX < 0 || m.cropX > width-crop))) throw new Error("DATA");
    // The original crop is rounded down to an even width before encoding.
    // Independent horizontal scaling maps its two edges to the whole output.
    const scale = reference.width / crop;
    // At the exact right edge, MLT affine can round the last column out
    // of bounds. Leave 1/100 of an output pixel beyond that edge.
    const offset = (x:number) => -x*scale + (x === width-crop ? .01 : 0);
    const rect = (x:number) => [Number(offset(x).toFixed(6)),0,
      Number((width*scale).toFixed(6)),reference.height,1].join(" ");
    const path = m.cropPath ?? [m.cropX!];
    const keys = cropKeyframes(path);
    if (keys.length === 1) {
      fixed++;
      return {rect:rect(path[0])};
    }
    moving++;
    keyframes += keys.length;
    return {rect:keys.map(i => i+"="+rect(path[i])).join(";")};
  });
  return moving || fixed ? {shots, moving, fixed, keyframes, referenceFrames} : null;
}

export function framingFilter(shot: Framing, start: number, end: number) {
  return [
    '    <filter in="' + start + '" out="' + (end-1) + '">',
    '      <property name="mlt_service">affine</property>',
    '      <property name="shotcut:filter">affineSizePosition</property>',
    '      <property name="transition.fill">1</property>',
    '      <property name="transition.distort">1</property>',
    '      <property name="transition.scale">0</property>',
    '      <property name="transition.rect">' + shot.rect + '</property>',
    '      <property name="transition.valign">middle</property>',
    '      <property name="transition.halign">center</property>',
    '      <property name="transition.repeat_off">1</property>',
    '    </filter>',
  ];
}
