import { pictures } from "./picture.ts";
import { BlobSource, Input, MP4, type Rotation } from "mediabunny";
import { motionGrid, type MotionGrid } from "./core/motion-grid.ts";
import { motionIssue, searchMotion, type MotionPick } from "./core/motion-search.ts";
import { nameKey, validName } from "./core/session.ts";
import { frameRates, MAX_SOURCES, validateEdit } from "./core/timing.ts";
import type { Clip, Edit } from "./core/types.ts";

// Coordinates in the editor always refer to the picture as displayed.
// Walk the coded Y plane in display order without allocating a rotated copy.
function displayPlane({offset,stride}: PlaneLayout, width: number, height: number, rotation: Rotation) {
  const right = width - 1, bottom = (height - 1) * stride;
  switch (rotation) {
    case 0: return {origin:offset, dx:1, dy:stride};
    case 90: return {origin:offset + bottom, dx:-stride, dy:1};
    case 180: return {origin:offset + bottom + right, dx:-1, dy:-stride};
    case 270: return {origin:offset + right, dx:stride, dy:-1};
  }
}

/** Integrate the Y plane into equal-height bands. Measure overlaps in
 * fractions of a pixel to avoid rounding rows at band boundaries.
 * Interpolate pixel centres horizontally onto the common search grid. */
function summarize(bytes: Uint8Array, plane: ReturnType<typeof displayPlane>, height: number, columns: number, grid: MotionGrid,
                   fullRange: boolean, sums: Int32Array) {
  const {rows,bands} = grid;
  const width = sums.length, out = new Uint8Array(rows * columns);
  const factor = fullRange ? 1 : 255 / 219;
  const scale = factor / height, bias = .5 - (fullRange ? 0 : 16 * factor);
  // Wider profiles use fewer bands. Averaging a full 90 source rows
  // can erase the small changes that distinguish adjacent frames.
  const units = rows * bands;
  for (let row = 0; row < rows; row++) {
    const top = (row*bands + Math.floor(bands/2)) * height, bottom = top + height;
    sums.fill(0);
    for (let y = Math.floor(top / units); y * units < bottom; y++) {
      const weight = Math.min(bottom, (y+1) * units) - Math.max(top, y * units);
      const start = plane.origin + plane.dy * y;
      for (let x = 0; x < width; x++) sums[x] += weight * bytes[start + plane.dx*x];
    }
    for (let x = 0; x < columns; x++) {
      let value: number;
      if (width === columns) value = sums[x];
      else {
        const pos = Math.max(0, (x + .5) * width / columns - .5);
        const i = Math.floor(pos);
        value = sums[i] + (sums[Math.min(width - 1, i+1)] - sums[i]) * (pos - i);
      }
      out[row * columns + x] = Math.min(255, Math.max(0, value * scale + bias));
    }
  }
  return out;
}

async function read(file: File, clip: Clip, columns: number, grid: MotionGrid, progress: (count: number) => void) {
  const {width, height, frameCount} = clip;
  const input = new Input({formats: [MP4], source: new BlobSource(file)});
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video || !(await video.canDecode()) ||
        await video.getDisplayWidth() !== width || await video.getDisplayHeight() !== height) {
      throw new Error("MOTION_FORMAT");
    }
    const sums = new Int32Array(width);
    const times: number[] = [], frames: Uint8Array[] = [];
    let bytes = new Uint8Array();
    for await (const sample of pictures(file,video)) {
      try {
        // Never allocate a summary beyond this clip's share of the budget.
        if (frames.length >= frameCount) throw new Error("DATA");
        const rect = sample.visibleRect;
        const {rotation, codedWidth, codedHeight} = sample;
        const sideways = rotation === 90 || rotation === 270;
        if (sample.flip || sample.displayWidth !== width || sample.displayHeight !== height ||
            codedWidth !== (sideways ? height : width) || codedHeight !== (sideways ? width : height) ||
            rect.left || rect.top || rect.width !== codedWidth || rect.height !== codedHeight ||
            (sample.format !== "I420" && sample.format !== "NV12")) throw new Error("MOTION_FORMAT");
        const size = sample.allocationSize();
        if (size > 2 * width * height) throw new Error("MOTION_FORMAT");
        if (size > bytes.length) bytes = new Uint8Array(size);
        const [plane] = await sample.copyTo(bytes);
        if (!plane || plane.stride < codedWidth || plane.offset < 0 ||
            plane.offset + plane.stride * (codedHeight - 1) + codedWidth > size) throw new Error("MOTION_FORMAT");
        const layout = displayPlane(plane, codedWidth, codedHeight, rotation);
        frames.push(summarize(bytes, layout, height, columns, grid, !!sample.colorSpace.fullRange, sums));
        times.push(sample.timestamp);
        if (frames.length % 24 === 0) progress(frames.length);
      } finally { sample.close(); }
    }
    if (frames.length !== frameCount) throw new Error("DATA");
    if (!frameRates(times).includes(clip.fps)) throw new Error("MOTION_FORMAT");
    progress(frameCount);
    return frames;
  } finally { input.dispose(); }
}

/** Optional review pass. Check all declared sizes before opening any file,
 * then verify each decoded sample against the first pass. */
export async function movingFrames(edit: Edit, reference: File, files: File[],
                                  progress: (value: number) => void): Promise<(MotionPick | null)[]> {
  const issue = motionIssue(edit);
  if (issue) throw new Error(issue);
  const clips = [edit.reference, ...edit.sources], media = [reference, ...files];
  try {
    validateEdit(edit);
    if (files.length !== edit.sources.length || files.length > MAX_SOURCES ||
        clips.some((clip, i) => !validName(clip.name) || clip.name !== media[i].name || !media[i].size) ||
        new Set(clips.map(c => nameKey(c.name))).size !== clips.length) throw new Error("DATA");
  } catch { throw new Error("DATA"); }

  const total = clips.reduce((sum, c) => sum + c.frameCount, 0);
  let done = 0;
  const report = (count: number) => progress(.7 * ((done + count) / total));
  report(0);
  const takes = new Map<string, Uint8Array[]>();
  const grid = motionGrid(edit.sources[0].width);
  let ref: Uint8Array[];
  try {
    ref = await read(reference, edit.reference, grid.crop, grid, report);
    done += ref.length;
    for (const [i, clip] of edit.sources.entries()) {
      const frames = await read(files[i], clip, grid.width, grid, report);
      takes.set(clip.id, frames);
      done += frames.length;
    }
  } catch (error) {
    if (error instanceof Error && error.message === "DATA") throw error;
    throw new Error("MOTION_FORMAT");
  }
  return searchMotion(ref, takes, edit.segments, value => progress(.7 + .3 * value), grid);
}
