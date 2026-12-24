import { BlobSource, Input, MP4, VideoSampleSink } from "mediabunny";
import { MOTION_CROP, MOTION_ROWS, MOTION_WIDTH, motionIssue, searchMotion, type MotionPick } from "./core/motion-search.ts";
import { nameKey, validName } from "./core/session.ts";
import { frameRates, MAX_SOURCES, validateEdit } from "./core/timing.ts";
import type { Clip, Edit } from "./core/types.ts";

/** Integrate the Y plane into equal-height bands. Measure overlaps in
 * eighteenths of a pixel to avoid rounding rows at band boundaries.
 * Interpolate pixel centres horizontally onto the common search grid. */
function summarize(bytes: Uint8Array, plane: PlaneLayout, height: number, columns: number,
                   fullRange: boolean, sums: Int32Array) {
  const width = sums.length, out = new Uint8Array(MOTION_ROWS * columns);
  const factor = fullRange ? 1 : 255 / 219;
  const scale = factor / height, bias = .5 - (fullRange ? 0 : 16 * factor);
  for (let row = 0; row < MOTION_ROWS; row++) {
    const top = row * height, bottom = top + height;
    sums.fill(0);
    for (let y = Math.floor(top / MOTION_ROWS); y * MOTION_ROWS < bottom; y++) {
      const weight = Math.min(bottom, (y+1) * MOTION_ROWS) - Math.max(top, y * MOTION_ROWS);
      const start = plane.offset + plane.stride * y;
      for (let x = 0; x < width; x++) sums[x] += weight * bytes[start+x];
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

async function read(file: File, clip: Clip, columns: number, progress: (count: number) => void) {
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
    for await (const sample of new VideoSampleSink(video).samples()) {
      try {
        // Never allocate a summary beyond this clip's share of the budget.
        if (frames.length >= frameCount) throw new Error("DATA");
        const rect = sample.visibleRect;
        if (sample.rotation || sample.flip || sample.displayWidth !== width || sample.displayHeight !== height ||
            sample.codedWidth !== width || sample.codedHeight !== height ||
            rect.left || rect.top || rect.width !== width || rect.height !== height ||
            (sample.format !== "I420" && sample.format !== "NV12")) throw new Error("MOTION_FORMAT");
        const size = sample.allocationSize();
        if (size > 2 * width * height) throw new Error("MOTION_FORMAT");
        if (size > bytes.length) bytes = new Uint8Array(size);
        const [plane] = await sample.copyTo(bytes);
        if (!plane || plane.stride < width || plane.offset < 0 ||
            plane.offset + plane.stride * (height - 1) + width > size) throw new Error("MOTION_FORMAT");
        frames.push(summarize(bytes, plane, height, columns, !!sample.colorSpace.fullRange, sums));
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
  let ref: Uint8Array[];
  try {
    ref = await read(reference, edit.reference, MOTION_CROP, report);
    done += ref.length;
    for (const [i, clip] of edit.sources.entries()) {
      const frames = await read(files[i], clip, MOTION_WIDTH, report);
      takes.set(clip.id, frames);
      done += frames.length;
    }
  } catch (error) {
    if (error instanceof Error && error.message === "DATA") throw error;
    throw new Error("MOTION_FORMAT");
  }
  const picks = searchMotion(ref, takes, edit.segments, value => progress(.7 + .3 * value));
  // The editor, session and overlay all use native source pixels. motionIssue
  // requires a single take size, so the same scale applies to every pick.
  const scale = edit.sources[0].width / MOTION_WIDTH;
  if (scale !== 1) for (const pick of picks) {
    if (pick) pick.x = Math.round(pick.x * scale);
  }
  return picks;
}
