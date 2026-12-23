import type { Clip, Edit, Still, Track } from "./core/types.ts";
import { MAX_FRAMES, MAX_SOURCES, sharedRate, validateEdit } from "./core/timing.ts";
import { matchTimeline } from "./core/match.ts";
import { decode } from "./media.ts";

function clip({ pixels: _, motion: __, ...rest }: Track): Clip { return rest; }

self.onmessage = async (event: MessageEvent<File[]>) => {
  const files = event.data;
  let current = "";
  try {
    if (files.length < 2 || files.length > MAX_SOURCES + 1) throw new Error("COUNT");
    if (new Set(files.map(f => f.name.toLowerCase())).size !== files.length) throw new Error("DUPLICATE");
    let budget = MAX_FRAMES;
    const tracks: Track[] = [];
    const groups: number[][] = [];
    const stills: Still[] = [];
    for (const [index, file] of files.entries()) {
      current = file.name;
      const progress = (p: number) => self.postMessage({ type: "decode", index, p });
      progress(0);
      const { rates, ...track } = await decode(file, index ? "s" + index : "reference", budget, progress, index ? undefined : stills);
      groups.push(rates);
      sharedRate(groups);
      budget -= track.frameCount;
      tracks.push(track);
    }
    current = "";
    const fps = sharedRate(groups);
    for (const track of tracks) track.fps = fps;
    const [ref, ...sources] = tracks;
    self.postMessage({ type: "match", p: 0 });
    const segments = matchTimeline(ref, sources, (p) => self.postMessage({ type: "match", p }));
    const edit: Edit = { reference: clip(ref), sources: sources.map(clip), segments };
    validateEdit(edit);
    self.postMessage({ type: "done", edit, stills });
  } catch (error) {
    self.postMessage({ type: "error", file: current, message: error instanceof Error ? error.message : String(error) });
  }
};
