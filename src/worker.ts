import { detectCuts } from "./core/scenes.ts";
import { findEdit } from "./core/find-edit.ts";
import { checkFootage, portraitInSet } from "./core/footage.ts";
import { movingFrames } from "./read-motion.ts";
import { inspectFootage } from "./read-footage.ts";
import { landscapeViews } from "./read-wide.ts";
import { isPortrait } from "./core/portrait-geometry.ts";
import { sourcePlacements } from "./core/portrait.ts";
import type { Clip, Edit, Still, Track } from "./core/types.ts";
import { MAX_FRAMES, MAX_SOURCES, sharedRate, validateEdit } from "./core/timing.ts";
import { findJoins, joinGroups } from "./core/continuity.ts";
import type { Join } from "./core/join.ts";
import { matchTimeline } from "./core/match.ts";
import { validName, nameKey } from "./core/session.ts";
import { decode, inspectMix, reopen } from "./media.ts";

function clip({ pixels: _, detail: __, ...rest }: Track): Clip { return rest; }

type Request = File[] | {split:File} | {discover:true,files:File[]} | {inspect:File[]} |
  {files:File[], portrait:true, scanRate?:number} |
  {files:File[], edit:Edit, rescan?:boolean, motion?:boolean} |
  {probe:{file:File,clip:Clip}[]};

// A separate instance checks only the takes used by the current recut.
// A slow or missing soundtrack must never hold up picture recovery.
self.onmessage = async (event: MessageEvent<Request>) => {
  if ("inspect" in event.data) {
    const results = await inspectFootage(event.data.inspect, index => self.postMessage({type:"inspecting",index}));
    self.postMessage({type:"inspected",results});
    return;
  }
  if ("probe" in event.data) {
    const results = [];
    for (const {file,clip} of event.data.probe) {
      results.push([clip.id,(await inspectMix(file,clip)).status]);
    }
    self.postMessage(results);
    return;
  }
  if ("split" in event.data) {
    try {
      const file = event.data.split;
      if (!validName(file.name)) throw new Error("NAME");
      const stills: Still[] = [];
      const {rates, ...track} = await decode(file,"reference",MAX_FRAMES,p=>
        self.postMessage({type:"decode",p}),stills);
      const reference = clip(track);
      const {cuts,suggestions} = detectCuts(track);
      const mix = await inspectMix(file,reference);
      self.postMessage({type:"split",reference,cuts,suggestions,stills,mix});
    } catch (error) {
      self.postMessage({type:"error",message:error instanceof Error ? error.message : "DATA"});
    }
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
    async function done(edit: Edit, joins: Join[] | null, file=files[0]) {
      const mix = await inspectMix(file, edit.reference);
      self.postMessage({ type: "done", edit, stills, mix, joins });
    }
    if ("portrait" in event.data) {
      current = files[0].name;
      // A new-take scan must use the existing project clock. A short
      // WebM reference can independently fit more than one frame rate.
      const rate = event.data.scanRate;
      const reference = await decode(files[0],"reference",budget,p=>
        self.postMessage({type:"decode",index:0,p,total:files.length*2-1}),rate ? undefined : stills);
      if (rate) {
        if (!reference.rates.includes(rate)) throw new Error("MIXED");
        reference.rates=[rate];
      }
      if (!isPortrait(reference.width,reference.height)) throw new Error("PORTRAIT");
      const {fps,sources,views}=await landscapeViews(reference,files.slice(1),
        budget-reference.frameCount,(pass,i,p)=>{
          current=files[i+1].name;
          const step=1+i+pass*(files.length-1);
          self.postMessage({type:"decode",index:i+1,p,step,total:files.length*2-1,pass});
        });
      current="";
      const {rates:_,...ref}=reference;
      ref.fps=fps;
      const candidates=matchTimeline(ref,views,p=>self.postMessage({type:"match",p}));
      self.postMessage({type:"checking"});
      const segments=sourcePlacements(ref,views,candidates);
      const edit:Edit={portrait:true,reference:clip(ref),sources,segments};
      validateEdit(edit);
      if (rate) self.postMessage({type:"done",edit});
      else await done(edit,[]);
      return;
    }
    if ("edit" in event.data) {
      const {edit} = event.data;
      validateEdit(edit);
      if (event.data.motion) {
        const picks = await movingFrames(edit, files[0], files.slice(1),
          p=>self.postMessage({type:"tracking",p}));
        self.postMessage({type:"motion",picks});
        return;
      }
      const clips = [edit.reference,...edit.sources];
      const pending = edit.portrait ? [] : joinGroups(edit.segments);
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
    async function finish(ordered: Track[], reference: File) {
      const [ref, ...sources] = ordered;
      self.postMessage({ type: "match", p: 0 });
      const segments = matchTimeline(ref, sources, p => self.postMessage({ type: "match", p }));
      const edit: Edit = { reference: clip(ref), sources: sources.map(clip), segments };
      validateEdit(edit);
      self.postMessage({type:"checking"});
      await done(edit,findJoins(segments,ref,sources),reference);
    }
    const discover = "discover" in event.data;
    if (discover) {
      const info = await inspectFootage(files,index => self.postMessage({type:"inspecting",index}));
      const vertical = portraitInSet(info);
      const scan = vertical<0 && files.length>=3 && !checkFootage(info,false).warning;
      self.postMessage({type:"setInfo",info,vertical,scan});
      if (!scan) return;
    }
    for (const [index, file] of files.entries()) {
      current = file.name;
      const progress = (p: number) => self.postMessage({ type: "decode", index, p });
      progress(0);
      const { rates, ...track } = await decode(file, index ? "s" + index : "reference", budget, progress, index || discover ? undefined : stills);
      groups.push(rates);
      sharedRate(groups);
      budget -= track.frameCount;
      tracks.push(track);
    }
    current = "";
    const fps = sharedRate(groups);
    for (const track of tracks) track.fps = fps;
    if (!discover) { await finish(tracks,files[0]); return; }

    const hint = findEdit(tracks,p=>self.postMessage({type:"comparing",p}));
    // Only this worker has the signatures and the corresponding File objects.
    // Accept one chosen index, never substitute a fresh set of media.
    self.onmessage = async ({data:{chosen}}:MessageEvent<{chosen:number}>)=>{
      self.onmessage = null;
      try {
        if (!Number.isInteger(chosen) || !tracks[chosen]) throw new Error("DATA");
        const ref = tracks[chosen];
        const rest = tracks.filter((_,i)=>i!==chosen);
        ref.id = "reference";
        rest.forEach((track,i)=>{ track.id = "s"+(i+1); });
        self.postMessage({type:"checking"});
        await reopen(files[chosen],ref,stills);
        await finish([ref,...rest],files[chosen]);
      } catch (error) {
        self.postMessage({type:"error",message:error instanceof Error ? error.message : String(error)});
      }
    };
    self.postMessage({type:"discovered",hint});
  } catch (error) {
    self.postMessage({ type: "error", file: current, message: error instanceof Error ? error.message : String(error) });
  }
};
