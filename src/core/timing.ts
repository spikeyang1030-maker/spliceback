import { cropWidth, isPortrait, isWide } from "./portrait-geometry.ts";
import type { Clip, Edit } from "./types.ts";

export const MAX_FRAMES = 120_000;
export const MAX_SOURCES = 128;

// Frame numbers are only meaningful if the presentation timestamps actually form a grid.
// WebM commonly quantizes timestamps to milliseconds. Permit small jitter, never a dropped frame.
export function frameRates(times: readonly number[]): number[] {
  const n = times.length;
  if (n < 3) throw new Error("SHORT");
  if (!times.every(Number.isFinite) || Math.abs(times[0]) > 0.005) throw new Error("START");
  for (let i = 1; i < n; i++) if (times[i] <= times[i - 1]) throw new Error("VFR");
  const span = times[n - 1] - times[0];
  const estimate = (n - 1) / span;
  const ms = times.every(t => Math.abs(t * 1000 - Math.round(t * 1000)) < 1e-5);
  if (estimate < .5 || estimate > 120.5 && !(ms && Math.abs(span*120 - n + 1) <= .061)) {
    throw new Error("RATE");
  }
  const exact: number[] = [];
  let best = 0, min = Infinity;
  const rates = Array.from({length:120}, (_,i)=>i+1).concat([24,30,48,60,120].map(x=>x*1000/1001));
  for (const fps of rates) {
    if (Math.abs(span*fps - n + 1) > .17) continue;
    let loss = 0, quantized = ms;
    for (let i = 1; i < n; i++) {
      const time = times[i] - times[0], distance = time*fps - i;
      if (Math.abs(distance) > .17) { loss = Infinity; break; }
      if (quantized && Math.abs(time - i/fps) > .00050001) quantized = false;
      loss += distance * distance;
    }
    if (!Number.isFinite(loss)) continue;
    if (quantized) exact.push(fps);
    if (loss < min) { best = fps; min = loss; }
  }
  if (!best) throw new Error("VFR");
  // A very short WebM may fit both integer and NTSC grids. Other files
  // in the edit should decide between them, not a rounded final timestamp.
  return exact.length ? exact : [best];
}

export function sharedRate(groups: number[][]): number {
  const fps = groups[0].find(rate=>groups.every(group=>group.includes(rate)));
  if (!fps) throw new Error("MIXED");
  return fps;
}

export function clock(frame: number, fps: number): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const nominal = Math.round(fps);
  const seconds = Math.floor(frame / nominal);
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60, frame % nominal].map(pad).join(":");
}

export function validateEdit(edit: Edit): void {
  const { reference, sources, segments } = edit;
  const clips = [reference, ...sources];
  const ids = new Set(clips.map(c => c.id));
  const names = new Set(clips.map(c => c.name.toLowerCase()));
  if (edit.splitOrder !== undefined) {
    const order = edit.splitOrder;
    if (edit.splitOnly !== true || !Array.isArray(order) || order.length !== segments.length ||
        new Set(order).size !== segments.length) throw new Error("DATA");
    for (const i of order) {
      if (!Number.isInteger(i) || i < 0 || i >= segments.length) throw new Error("DATA");
    }
  }
  if (edit.splitOnly) {
    if (edit.splitOnly !== true || sources.length || edit.portrait ||
        segments.some(s=>s.status!=="kept" || s.match || s.alternatives.length)) throw new Error("DATA");
  } else if (!sources.length) throw new Error("DUPLICATE");
  if (ids.size !== clips.length || names.size !== clips.length) throw new Error("DUPLICATE");
  const byId = new Map<string, Clip>(sources.map(s => [s.id, s]));
  for (const clip of clips) {
    if (clip.fps !== reference.fps || !Number.isFinite(clip.fps) || clip.fps <= 0) throw new Error("MIXED");
    if (![clip.frameCount, clip.width, clip.height].every(x => Number.isSafeInteger(x) && x > 0)) throw new Error("DATA");
  }
  let cursor = 0;
  for (const part of segments) {
    if (part.start !== cursor || !Number.isSafeInteger(part.end) || part.end <= cursor) throw new Error("DATA");
    if (!["matched", "ambiguous", "missing", "kept"].includes(part.status) ||
        (part.status === "matched") !== Boolean(part.match)) throw new Error("DATA");
    for (const c of [...part.alternatives, ...(part.match ? [part.match] : [])]) {
      const src = byId.get(c.sourceId);
      if (!src || !Number.isSafeInteger(c.sourceStart) || c.sourceStart < 0 ||
          c.sourceStart + part.end - part.start > src.frameCount ||
          !(c.score >= 0 && c.score <= 1)) throw new Error("DATA");
      if (c.cropPath !== undefined) {
        if (edit.portrait !== true || !isPortrait(reference.width, reference.height) ||
            !isWide(src.width, src.height) || c.cropX !== undefined || c.manual !== true || c.score !== 0 ||
            !Array.isArray(c.cropPath) || c.cropPath.length !== part.end - part.start) throw new Error("DATA");
        const limit = src.width - cropWidth(src.height);
        // Array.every would skip holes in a sparse path.
        for (const x of c.cropPath) {
          if (!Number.isSafeInteger(x) || x < 0 || x > limit) throw new Error("DATA");
        }
      }
    }
    cursor = part.end;
  }
  if (cursor !== reference.frameCount) throw new Error("DATA");
}

/** The segments keep their original frame numbers. Iterate them in the
 * requested order when writing a project or rendering the picture track. */
export function playbackSegments(edit: Edit) {
  validateEdit(edit);
  return edit.splitOrder?.map(i => edit.segments[i]) ?? edit.segments;
}
