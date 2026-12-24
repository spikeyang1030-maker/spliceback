import { fingerprint } from "./session.ts";
import { splitMovie } from "./scenes.ts";
import type { Clip } from "./types.ts";

export const MAX_ORDERED_SHOTS = 256;
const limit = 1024 * 1024;
const version = "SpliceBack/cuts/1";

export interface ShotLayout { order: number[]; selected: number }
export interface SceneProgress {
  cuts: number[];
  frame: number;
  layout: ShotLayout | null;
}

function requireValid(ok: unknown): asserts ok {
  if (!ok) throw new Error("CUT_PROGRESS");
}

function fields(value: unknown, keys: string[]): asserts value is Record<string,unknown> {
  requireValid(value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(k=>Object.hasOwn(value,k)));
}

// Use the scanned video's metadata and the timeline exporter's validation.
// A saved file cannot supply filenames, media, timestamps or rendered data.
function checked(state: unknown, clip: Clip): SceneProgress {
  fields(state, ["cuts","frame","layout"]);
  const { cuts, frame, layout } = state;
  requireValid(Array.isArray(cuts) && cuts.length < clip.frameCount);
  requireValid(typeof frame === "number" && Number.isInteger(frame) && frame >= 1 && frame < clip.frameCount);
  let cards: ShotLayout | null = null;
  if (layout !== null) {
    fields(layout, ["order","selected"]);
    const { order, selected } = layout;
    requireValid(Array.isArray(order) && order.length === cuts.length+1 &&
      order.length >= 2 && order.length <= MAX_ORDERED_SHOTS);
    requireValid(typeof selected === "number" && Number.isInteger(selected) && selected >= 0 && selected < order.length);
    cards = { order: order.slice(), selected };
  }
  try { splitMovie(clip,cuts,cards?.order); }
  catch { throw new Error("CUT_PROGRESS"); }
  return { cuts: cuts.slice(), frame, layout: cards };
}

export async function saveSceneProgress(file: File, clip: Clip, state: SceneProgress) {
  // Freeze the click-time edit before the asynchronous file read.
  const progress = checked(state,clip);
  const {size,sha256} = await fingerprint(file);
  const {frameCount,width,height,fps} = clip;
  return JSON.stringify({version,size,sha256,frameCount,width,height,fps,progress});
}

export async function openSceneProgress(saved: Blob, file: File, clip: Clip): Promise<SceneProgress> {
  requireValid(saved.size > 0 && saved.size <= limit);
  let data: unknown;
  try { data = JSON.parse(await saved.text()); }
  catch { throw new Error("CUT_PROGRESS"); }
  fields(data, ["version","size","sha256","frameCount","width","height","fps","progress"]);
  requireValid(data.version === version);
  if (data.size !== file.size || data.frameCount !== clip.frameCount || data.width !== clip.width ||
      data.height !== clip.height || data.fps !== clip.fps || data.sha256 !== (await fingerprint(file)).sha256) {
    throw new Error("CUT_VIDEO");
  }
  return checked(data.progress,clip);
}
