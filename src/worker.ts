import type { Clip, Edit, Still, Track } from "./core/types.ts";
import { MAX_FRAMES, MAX_SOURCES, sharedRate, validateEdit } from "./core/timing.ts";
import { matchTimeline } from "./core/match.ts";
import { validName, nameKey } from "./core/session.ts";
import { decode, inspectMix, reopen } from "./media.ts";

function clip({ pixels: _, detail: __, ...rest }: Track): Clip { return rest; }

// A separate instance checks only the takes used by the current recut.
// A slow or missing soundtrack must never hold up picture recovery.
self.onmessage = async (event: MessageEvent<File[] | {files:File[], edit:Edit} | {probe:{file:File,clip:Clip}[]}>) => {
  if ("probe" in event.data) {
    const results = [];
    for (const {file,clip} of event.data.probe) {
      results.push([clip.id,(await inspectMix(file,clip)).status]);
    }
    self.postMessage(results);
    return;
  }
  const files = Array.isArray(event.data) ? event.data : event.data.files;
  let current = "";
  try {
    if (files.length < 2 || files.length > MAX_SOURCES + 1) throw new Error("COUNT");
    if (files.some(f => !validName(f.name))) throw new Error("NAME");
    if (new Set(files.map(f => nameKey(f.name))).size !== files.length) throw new Error("DUPLICATE");
    let budget = MAX_FRAMES;
    const tracks: Track[] = [];
    const groups: number[][] = [];
    const stills: Still[] = [];
    async function done(edit: Edit) {
      const mix = await inspectMix(files[0], edit.reference);
      self.postMessage({ type: "done", edit, stills, mix });
    }
    if (!Array.isArray(event.data)) {
      const {edit} = event.data;
      validateEdit(edit);
      const clips = [edit.reference,...edit.sources];
      for (const [index,file] of files.entries()) {
        current = file.name;
        self.postMessage({type:"decode", index, p:0});
        await reopen(file, clips[index], index === 0 ? stills : undefined);
      }
      await done(edit);
      return;
    }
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
    await done(edit);
  } catch (error) {
    self.postMessage({ type: "error", file: current, message: error instanceof Error ? error.message : String(error) });
  }
};
