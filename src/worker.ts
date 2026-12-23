import type { Clip, Edit, Still, Track } from "./core/types.ts";
import { MAX_FRAMES, MAX_SOURCES, sharedRate, validateEdit } from "./core/timing.ts";
import { findJoins, joinGroups } from "./core/continuity.ts";
import type { Join } from "./core/join.ts";
import { matchTimeline } from "./core/match.ts";
import { validName, nameKey } from "./core/session.ts";
import { decode, inspectMix, reopen } from "./media.ts";

function clip({ pixels: _, detail: __, ...rest }: Track): Clip { return rest; }

// A separate instance checks only the takes used by the current recut.
// A slow or missing soundtrack must never hold up picture recovery.
self.onmessage = async (event: MessageEvent<File[] | {files:File[], edit:Edit, rescan?:boolean} | {probe:{file:File,clip:Clip}[]}>) => {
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
    async function done(edit: Edit, joins: Join[] | null) {
      const mix = await inspectMix(files[0], edit.reference);
      self.postMessage({ type: "done", edit, stills, mix, joins });
    }
    if (!Array.isArray(event.data)) {
      const {edit} = event.data;
      validateEdit(edit);
      const clips = [edit.reference,...edit.sources];
      const pending = joinGroups(edit.segments);
      // Reopening only checks metadata and rebuilds the filmstrip. A user
      // can separately request a fresh scan of the relevant files.
      if (event.data.rescan) {
        if (!pending.length) { self.postMessage({type:"joins",joins:[]}); return; }
        const required = new Set(pending.map(g => g[0].alternatives[0].sourceId));
        for (const [index,file] of files.entries()) {
          const expected = clips[index];
          if (index && !required.has(expected.id)) continue;
          current = file.name;
          const step = tracks.length, total = required.size + 1;
          const progress = (p:number) => self.postMessage({type:"decode",index,p,step,total});
          progress(0);
          const track = await decode(file,expected.id,budget,progress);
          if (track.frameCount !== expected.frameCount || track.width !== expected.width ||
              track.height !== expected.height || !track.rates.includes(expected.fps)) throw new Error("SESSION_FILES");
          budget -= track.frameCount;
          tracks.push(track);
        }
        self.postMessage({type:"checking"});
        self.postMessage({type:"joins", joins:findJoins(edit.segments,tracks[0],tracks.slice(1))});
        return;
      }
      for (const [index,file] of files.entries()) {
        current = file.name;
        self.postMessage({type:"decode", index, p:0});
        await reopen(file, clips[index], index === 0 ? stills : undefined);
      }
      await done(edit,pending.length ? null : []);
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
    self.postMessage({type:"checking"});
    await done(edit,findJoins(segments,ref,sources));
  } catch (error) {
    self.postMessage({ type: "error", file: current, message: error instanceof Error ? error.message : String(error) });
  }
};
