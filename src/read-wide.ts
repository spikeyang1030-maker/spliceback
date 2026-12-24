import { pictures } from "./picture.ts";
import { BlobSource, Input, MP4, QTFF, WEBM, VideoSampleSink } from "mediabunny";
import { createView, CropSearch, SAMPLE_STEP, STRIP_HEIGHT, Strips, type View } from "./core/crop-search.ts";
import { isWide } from "./core/portrait-geometry.ts";
import { frameRates, sharedRate } from "./core/timing.ts";
import type { Clip, Track } from "./core/types.ts";

type Progress = (pass: number, index: number, fraction: number) => void;

async function read(file:File, budget:number, every:number, progress:(n:number)=>void,
                    visit:(strips:Strips,frame:number)=>void) {
  const input = new Input({formats:[MP4,QTFF,WEBM],source:new BlobSource(file)});
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video || !(await video.canDecode())) throw new Error("CODEC");
    const width = await video.getDisplayWidth(), height = await video.getDisplayHeight();
    if (!isWide(width,height)) throw new Error("WIDE");
    const strips = new Strips({width,height});
    const ctx = new OffscreenCanvas(strips.width,STRIP_HEIGHT)
      .getContext("2d",{alpha:false,willReadFrequently:true});
    if (!ctx) throw new Error("BROWSER");
    ctx.imageSmoothingQuality = "high";
    const duration = await video.getDurationFromMetadata() ?? await video.computeDuration();
    const timestamps:number[] = [];
    for await (const sample of pictures(file,video)) {
      try {
        const i = timestamps.length;
        if (i>=budget) throw new Error("LIMIT");
        if (sample.displayWidth!==width || sample.displayHeight!==height) throw new Error("SIZE");
        if (i%every===0) {
          sample.draw(ctx,0,0,strips.width,STRIP_HEIGHT);
          strips.read(ctx.getImageData(0,0,strips.width,STRIP_HEIGHT).data);
          visit(strips,i);
        }
        timestamps.push(sample.timestamp);
        if (i%24===0 && duration>0) progress(Math.min(.99,sample.timestamp/duration));
      } finally { sample.close(); }
    }
    const rates=frameRates(timestamps);
    progress(1);
    return {width,height,travel:strips.travel,frameCount:timestamps.length,rates};
  } finally { input.dispose(); }
}

/** Locate likely windows on sparse frames, then extract all selected windows
 * in one more pass per needed file. Neither pass stores decoded pictures. */
export async function landscapeViews(ref: Track & {rates:number[]}, files: File[],
                                     budget:number, onProgress:Progress) {
  const search = new CropSearch(ref);
  const sources: Clip[] = [], positions:number[][] = [], groups=[ref.rates];
  let left=budget;
  for (const [i,file] of files.entries()) {
    const progress = (n:number)=>onProgress(0,i,n);
    progress(0);
    search.reset();
    const {width,height,frameCount,rates,travel} =
      await read(file,left,SAMPLE_STEP,progress,strips=>search.sample(strips));
    groups.push(rates);
    const fps=sharedRate(groups);
    sources.push({id:"s"+(i+1),name:file.name,width,height,frameCount,fps});
    positions.push(search.positions(travel));
    left-=frameCount;
  }
  const fps=sharedRate(groups);
  // Count views against the same feature budget as ordinary recovery.
  const activeFrames=sources.reduce((n,s,i)=>positions[i].length ? n+s.frameCount : n,0);
  const limit=Math.floor(budget/Math.max(1,activeFrames));
  const views:View[]=[];
  for (const [i,clip] of sources.entries()) {
    clip.fps=fps;
    const chosen=positions[i].slice(0,limit).map(x=>createView(clip,x));
    const progress=(n:number)=>onProgress(1,i,n);
    if (!chosen.length) { progress(1); continue; }
    progress(0);
    const actual=await read(files[i],clip.frameCount,1,progress,(strips,frame)=>{
      for (const v of chosen) strips.project(v.cropX,v.pixels,frame,v);
    });
    if (actual.frameCount!==clip.frameCount || actual.width!==clip.width ||
        actual.height!==clip.height || !actual.rates.includes(fps)) throw new Error("DATA");
    views.push(...chosen);
  }
  return {fps,sources,views};
}
