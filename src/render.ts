import { sourceColor, convert170To709 } from "./core/render-color.ts";
import { pack709 } from "./core/pack-709.ts";
import {
  BlobSource, BufferTarget, EncodedAudioPacketSource, Input, MP4, Mp4OutputFormat, Output, QTFF, Quality,
  VideoSample, VideoSampleSink, VideoSampleSource, WEBM,
} from "mediabunny";
import { aacDelay, encodeTakes } from "./encode-takes.ts";
import { takePcm } from "./take-pcm.ts";
import { movieLimit, mp4Limit } from "./core/recut.ts";
import { roughCutPlan } from "./core/rough-cut.ts";
import { comparisonPlan } from "./core/comparison.ts";
import { cropWidth, isUhd } from "./core/portrait-geometry.ts";
import { playbackSegments, validateEdit } from "./core/timing.ts";
import type { Clip, Edit, Segment } from "./core/types.ts";

interface Shot {
  clip: Clip;
  file: File;
  sourceStart: number;
  length: number;
  assume601?: boolean;
  target709?: {width: number; height: number} | "composite";
}

function plan(edit: Edit, files: readonly File[], rough: boolean) {
  const {reference, sources, segments} = edit;
  if (!rough && segments.some(s => s.status !== "matched" || !s.match)) throw new Error("RENDER_MATCH");
  let wide: ReturnType<typeof roughCutPlan> = null;
  try {
    if (rough) wide = roughCutPlan(edit);
    else validateEdit(edit);
  } catch { throw new Error("RENDER_SOURCE"); }
  if (rough && !wide) throw new Error("RENDER_MATCH");
  const limit = wide?.limit ?? mp4Limit(edit);
  if (limit) throw new Error(limit);
  const media = wide ? [reference, ...sources] : sources;
  const shots = timelineShots(segments, media, files, wide ? reference : undefined);
  // A rotated take can decode through RGB. Give every landscape shot
  // the same output range, even after the final gap has been linked.
  for (const shot of shots) shot.target709 = wide ?? (edit.portrait ? shot.clip : undefined);
  const {fps, frameCount} = reference;
  const {width,height} = wide ?? shots[0].clip;
  return {width, height, fps, frameCount, shots};
}

function timelineShots(segments: Segment[], media: Clip[], files: readonly File[], fallback?: Clip) {
  if (files.length !== media.length || media.some((s,i) => files[i]?.name !== s.name)) {
    throw new Error("RENDER_SOURCE");
  }
  const byId = new Map(media.map((clip,i) => [clip.id, {clip, file:files[i]}]));
  const shots: Shot[] = [];
  for (const {start, end, match} of segments) {
    // Single-file edits and rough cuts may fall back to the export.
    // Use its original clock even when the playback order has changed.
    const sourceId = match?.sourceId ?? fallback?.id;
    if (sourceId === undefined) throw new Error("RENDER_MATCH");
    const sourceStart = match?.sourceStart ?? start;
    const previous = shots.at(-1);
    if (previous?.clip.id === sourceId && previous.sourceStart + previous.length === sourceStart) {
      previous.length += end - start; // No new seek for adjacent pieces of one take.
    } else {
      shots.push({...byId.get(sourceId)!, sourceStart, length:end - start});
    }
  }
  return shots;
}

class SourceError extends Error {}

type Composition = {reference: Shot} | {cropPath: number[]};

// AVC exports signal one matrix for the whole movie. Plan from just the
// used takes so changing the first cut cannot recolour the remaining ones.
async function planColor(shots: Shot[], signal: AbortSignal, composition?: Composition) {
  const inputs = composition && "reference" in composition ? [...shots, composition.reference] : shots;
  const profiles = new Set<string | null>();
  const untagged = new Set<File>();
  let transform = false;
  for (const file of new Set(inputs.map(shot => shot.file))) {
    signal.throwIfAborted();
    const input = new Input({formats:[MP4, QTFF, WEBM], source:new BlobSource(file)});
    const dispose = () => input.dispose();
    signal.addEventListener("abort",dispose,{once:true});
    try {
      const video = await input.getPrimaryVideoTrack();
      if (!video) throw new SourceError("RENDER_SOURCE");
      const {assume601,profile} = sourceColor(await video.getCodec(),await video.getCodedHeight(),
        await video.getColorSpace());
      if (assume601) untagged.add(file);
      profiles.add(profile);
      const {num,den} = await video.getPixelAspectRatio();
      if (num !== den || await video.getRotation() || await video.getFlip()) transform = true;
    } catch {
      signal.throwIfAborted();
      throw new SourceError("RENDER_SOURCE");
    } finally {
      signal.removeEventListener("abort",dispose);
      input.dispose();
    }
  }
  if ((composition || inputs.some(s => isUhd(s.clip))) && profiles.has(null)) throw new SourceError("RENDER_COLOR");
  const normalize = !profiles.has(null) && (profiles.size > 1 || transform);
  for (const shot of inputs) {
    shot.assume601 = untagged.has(shot.file);
    if (composition) shot.target709 = "composite";
    else if (normalize) shot.target709 ??= shot.clip;
  }
}

function needsPrimaryConversion({colorSpace}: VideoSample) {
  return colorSpace.primaries === "smpte170m" &&
    (colorSpace.transfer === "smpte170m" || colorSpace.transfer === "bt709");
}

function picture709(pixels: Uint8ClampedArray, width: number, height: number, canvasWidth: number, sample: VideoSample) {
  return new VideoSample(pack709(pixels,width,height,canvasWidth),{
    format:"I420",codedWidth:canvasWidth,codedHeight:height,timestamp:sample.timestamp,duration:sample.duration,
    colorSpace:{primaries:"bt709",transfer:"bt709",matrix:"bt709",fullRange:false},
  });
}

// Reinterpret the visible planes without a lossy trip through RGB. Preserve
// the display transform for the existing rotation and pillarbox pass.
async function tag601(frame: VideoSample) {
  const {format, codedWidth, codedHeight, displayWidth, displayHeight, rotation, flip, timestamp, duration} = frame;
  if ((format !== "NV12" && format !== "I420") || frame.colorSpace.fullRange ||
      frame.colorSpace.matrix !== "bt709") return frame;
  const bytes = new Uint8Array(frame.allocationSize());
  const layout = await frame.copyTo(bytes);
  return new VideoSample(bytes,{format, layout, codedWidth, codedHeight, displayWidth, displayHeight,
    rotation, flip, timestamp, duration,
    colorSpace:{primaries:"smpte170m",transfer:"smpte170m",matrix:"smpte170m",fullRange:false}});
}

/** The caller borrows one frame until it asks for the next, or closes the iterator. */
async function* decodeRange({clip, file, sourceStart, length, target709, assume601}: Shot, signal: AbortSignal, retry = false) {
  signal.throwIfAborted();
  const input = new Input({formats:[MP4, QTFF, WEBM], source:new BlobSource(file)});
  const dispose = () => input.dispose();
  signal.addEventListener("abort", dispose, {once:true});
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video || !await video.canDecode()) throw new SourceError("RENDER_SOURCE");
    const sink = new VideoSampleSink(video, retry ? {hardwareAcceleration:"prefer-software"} : {});
    // samples() decodes from a keyframe and presents in display order, including B-frames.
    // Seek between frames. At <=60 fps the .005 s origin and .17 frame jitter allowed by
    // frameRates() sum to less than half a frame, so every source index rounds unambiguously.
    const seek = sourceStart ? (sourceStart - .5) / clip.fps : undefined;
    let next = sourceStart;
    // Keep native HD video on the original path. Normalize the vertical
    // insert, full-range or non-709 takes and display transforms before
    // interleaving them in a single stream with one range declaration.
    let context: OffscreenCanvasRenderingContext2D | undefined;
    for await (const frame of sink.samples(seek)) {
      let sample = frame;
      try {
        signal.throwIfAborted();
        const index = Math.round(sample.timestamp * clip.fps);
        // A sink may assign the next packet time to the next decoded
        // picture. If the decoder skipped one, those assigned times can
        // look perfect while every picture after the gap is a frame late.
        const decoded = sample.toCanvasImageSource();
        if (decoded instanceof VideoFrame && Math.round(decoded.timestamp * clip.fps / 1e6) !== index) {
          throw new SourceError("RENDER_SOURCE");
        }
        if (next === sourceStart && index < sourceStart) continue;
        if (index !== next) throw new SourceError("RENDER_SOURCE");
        if (sample.displayWidth !== clip.width || sample.displayHeight !== clip.height) {
          throw new SourceError("RENDER_SIZE");
        }
        if (assume601) sample = await tag601(frame);
        const transform = sample.rotation || sample.flip || sample.codedWidth !== clip.width || sample.codedHeight !== clip.height;
        if (target709 === "composite") {
          // Let draw() apply the display transform directly at the output size.
          yield sample;
        } else if (target709 && (clip.width!==target709.width || clip.height!==target709.height ||
            transform || sample.colorSpace.fullRange || sample.colorSpace.matrix!=="bt709" ||
            sample.colorSpace.primaries==="smpte170m")) {
          const {width,height}=target709;
          const drawWidth = clip.height===height && clip.width===width ? width :
            Math.max(4,4*Math.round(height*clip.width/clip.height/4));
          if (!context) {
            context=new OffscreenCanvas(drawWidth,height).getContext("2d",{alpha:false,willReadFrequently:true}) ?? undefined;
            if (!context) throw new SourceError("RENDER_CODEC");
            context.imageSmoothingQuality="high";
          }
          sample.draw(context,0,0,drawWidth,height);
          const pixels=context.getImageData(0,0,drawWidth,height).data;
          if (needsPrimaryConversion(sample)) convert170To709(pixels);
          const picture=picture709(pixels,drawWidth,height,width,sample);
          try { yield picture; } finally { picture.close(); }
        } else if (transform) {
          const picture = await sample.transform({alpha:"discard"});
          try { yield picture; } finally { picture.close(); }
        } else {
          yield sample;
        }
        if (++next === sourceStart + length) return;
      } finally {
        if (sample !== frame) sample.close();
        frame.close();
      }
    }
    throw new SourceError("RENDER_SOURCE");
  } catch (cause) {
    if (cause instanceof SourceError) throw cause;
    throw new SourceError("RENDER_SOURCE", {cause});
  } finally {
    signal.removeEventListener("abort", dispose);
    input.dispose();
  }
}

// A decoder can stop delivering frames partway through a valid take.
// Reopen once at the first missing picture, keeping the same timestamp
// checks. Never replay frames already encoded or fill a hole by guessing.
async function* pictures(shot: Shot, signal: AbortSignal) {
  let consumed = 0;
  try {
    for await (const picture of decodeRange(shot,signal)) {
      yield picture;
      consumed++;
    }
  } catch (cause) {
    signal.throwIfAborted();
    if (!(cause instanceof SourceError) || cause.message !== "RENDER_SOURCE" || consumed >= shot.length) throw cause;
    yield* decodeRange({...shot, sourceStart:shot.sourceStart+consumed, length:shot.length-consumed},signal,true);
  }
}

async function* timeline(shots: Shot[], signal: AbortSignal) {
  for (const shot of shots) yield* pictures(shot,signal);
}

async function* portraitPictures(shots: Shot[], cropPath: number[], width: number, height: number, signal: AbortSignal) {
  const context = new OffscreenCanvas(width,height).getContext("2d",{alpha:false,willReadFrequently:true});
  if (!context) throw new SourceError("RENDER_CODEC");
  context.imageSmoothingQuality = "high";
  let frame = 0;
  for await (const take of timeline(shots,signal)) {
    signal.throwIfAborted();
    context.clearRect(0,0,width,height);
    const h = take.displayHeight;
    take.draw(context,cropPath[frame++],0,cropWidth(h),h,0,0,width,height);
    const pixels = context.getImageData(0,0,width,height).data;
    if (needsPrimaryConversion(take)) convert170To709(pixels);
    const picture = picture709(pixels,width,height,width,take);
    try { yield picture; } finally { picture.close(); }
  }
}

const wideWidth = 640, portraitWidth = 202;
const comparisonSize = {width:wideWidth + portraitWidth, height:360};

// The reference runs continuously across take changes. Borrow one sample
// from each decoder, draw both directly at the output size, and pack once.
async function* pairedPictures(shots: Shot[], reference: Shot, signal: AbortSignal) {
  const {width,height} = comparisonSize;
  const context = new OffscreenCanvas(width,height).getContext("2d",{alpha:false,willReadFrequently:true});
  if (!context) throw new SourceError("RENDER_CODEC");
  context.imageSmoothingQuality = "high";
  const portrait = pictures(reference,signal);
  try {
    for await (const take of timeline(shots,signal)) {
      const next = await portrait.next();
      if (next.done) throw new SourceError("RENDER_SOURCE");
      signal.throwIfAborted();
      context.clearRect(0,0,width,height);
      take.draw(context,0,0,wideWidth,height);
      next.value.draw(context,wideWidth,0,portraitWidth,height);
      const pixels = context.getImageData(0,0,width,height).data;
      const left = needsPrimaryConversion(take), right = needsPrimaryConversion(next.value);
      if (left && right) convert170To709(pixels);
      else if (left || right) {
        for (let row = 0; row < pixels.length; row += width*4) {
          const split = row + wideWidth*4;
          convert170To709(left ? pixels.subarray(row,split) : pixels.subarray(split,row+width*4));
        }
      }
      const picture = picture709(pixels,width,height,width,take);
      try { yield picture; } finally { picture.close(); }
    }
  } finally {
    await portrait.return();
  }
}

// Finish the audio pass first so an unsupported encoder fails immediately.
// Only the compressed packets survive into the video pass.
async function soundtrack(shots: Shot[], fps: number, signal: AbortSignal, progress: (fraction: number) => void) {
  const delay = await aacDelay(signal);
  const pcm = await takePcm(shots, fps, signal, ratio => progress(.12 * ratio));
  const result = await encodeTakes(pcm, delay, signal);
  progress(.2);
  return result;
}

/** Render the confirmed takes only. The reference supplies the output clock, never media. */
export async function renderMovie(edit: Edit, files: readonly File[], progress: (fraction: number) => void,
                                  signal: AbortSignal, sourceSound = false): Promise<Blob> {
  signal.throwIfAborted();
  return encode(plan(edit, files, false), progress, signal, sourceSound);
}

/** All picture ranges are from one file. Reordering never implies that
 * speech or music can be cut safely, so this preview has no audio track. */
export async function renderSplit(edit: Edit, file: File, progress: (fraction: number) => void,
                                  signal: AbortSignal): Promise<Blob> {
  signal.throwIfAborted();
  const clip = edit.reference;
  if (!edit.splitOnly || file.name !== clip.name) throw new Error("RENDER_SOURCE");
  const limit = movieLimit(clip, clip);
  if (limit) throw new Error(limit);
  const shots = timelineShots(playbackSegments(edit), [clip], [file], clip);
  const {width,height,fps,frameCount} = clip;
  return encode({width,height,fps,frameCount,shots},progress,signal,false);
}

/** Silent, original-timing preview. Files start with the portrait reference. */
export async function renderRoughCut(edit: Edit, files: readonly File[], progress: (fraction: number) => void,
                                     signal: AbortSignal): Promise<Blob> {
  signal.throwIfAborted();
  return encode(plan(edit, files, true), progress, signal, false);
}

/** One silent track containing only the selected take and reference pictures. */
export async function renderComparison(edit: Edit, files: readonly File[], index: number | null,
                                       progress: (fraction: number) => void, signal: AbortSignal): Promise<Blob> {
  signal.throwIfAborted();
  const selection = comparisonPlan(edit,index);
  if (!selection) throw new Error("RENDER_MATCH");
  const {segments,start,frameCount,fps} = selection;
  const shots = timelineShots(segments,[edit.reference,...edit.sources],files);
  const reference = {clip:edit.reference,file:files[0],sourceStart:start,length:frameCount};
  return encode({...comparisonSize, fps, frameCount, shots},progress,signal,false,{reference});
}

/** Silent portrait at the reference size, drawn exclusively from confirmed landscape takes. */
export async function renderPortrait(edit: Edit, files: readonly File[], index: number | null,
                                     progress: (fraction: number) => void, signal: AbortSignal): Promise<Blob> {
  signal.throwIfAborted();
  const selection = comparisonPlan(edit,index);
  if (!selection) throw new Error("RENDER_MATCH");
  const {width,height} = edit.reference;
  if (width%2 || height%2) throw new Error("RENDER_SIZE");
  if (files[0]?.name !== edit.reference.name) throw new Error("RENDER_SOURCE");
  const {segments,frameCount,fps} = selection;
  const shots = timelineShots(segments,edit.sources,files.slice(1));
  // Keep source pixels on the output clock even where adjacent shots share a decoder.
  const cropPath = segments.flatMap(({start,end,match}) =>
    match!.cropPath ?? Array<number>(end-start).fill(match!.cropX!));
  return encode({width,height,fps,frameCount,shots},progress,signal,false,{cropPath});
}

async function encode({width, height, fps, frameCount, shots}: ReturnType<typeof plan>,
                      progress: (fraction: number) => void, signal: AbortSignal, sourceSound: boolean,
                      composition?: Composition): Promise<Blob> {
  if (!globalThis.VideoDecoder || !globalThis.VideoEncoder) throw new Error("RENDER_CODEC");
  progress(0);
  await planColor(shots,signal,composition);
  const audio = sourceSound ? await soundtrack(shots, fps, signal, progress) : undefined;
  const target = new BufferTarget();
  const output = new Output({format:new Mp4OutputFormat({fastStart:false}), target});
  // Keep only the compressed movie in memory. Scale the bit budget with pixel rate.
  const bitrate = Math.max(1_000_000, Math.min(16_000_000, Math.round(width * height * fps * .2)));
  const encoded = new Set<number>();
  let packets = 0;
  const encoder = new VideoSampleSource({
    codec:"avc", quality:new Quality({bitrate}), latencyMode:"quality",
    onEncodedPacket(packet) {
      packets++;
      const i = Math.round(packet.timestamp * fps);
      if (i >= 0 && i < frameCount) encoded.add(i);
    },
  });
  output.addVideoTrack(encoder, {frameRate:fps});
  const track = audio && new EncodedAudioPacketSource("aac");
  if (track) output.addAudioTrack(track);
  let soundIndex = 0;
  try {
    await output.start();
    let frame = 0;
    const frames = !composition ? timeline(shots,signal) :
      "reference" in composition ? pairedPictures(shots,composition.reference,signal) :
      portraitPictures(shots,composition.cropPath,width,height,signal);
    for await (const picture of frames) {
      signal.throwIfAborted();
      picture.setTimestamp(frame / fps);
      picture.setDuration(1 / fps);
      await encoder.add(picture);
      frame++;
      if (audio && track) {
        while (soundIndex < audio.packets.length && audio.packets[soundIndex].timestamp < frame / fps) {
          await track.add(audio.packets[soundIndex], soundIndex ? undefined : {decoderConfig:audio.decoderConfig});
          soundIndex++;
        }
      }
      if (frame % 6 === 0 || frame === frameCount) {
        const fraction = frame / (frameCount + 1);
        progress(audio ? .2 + .8 * fraction : fraction);
      }
    }
    signal.throwIfAborted();
    if (audio && soundIndex !== audio.packets.length) throw new SourceError("RENDER_AUDIO");
    await output.finalize();
    signal.throwIfAborted();
    if (!target.buffer?.byteLength || packets !== frameCount || encoded.size !== frameCount) {
      throw new Error("Incomplete MP4");
    }
    const blob = new Blob([target.buffer], {type:"video/mp4"});
    progress(1);
    return blob;
  } catch (cause) {
    signal.throwIfAborted();
    if (cause instanceof SourceError) throw cause;
    throw new Error("RENDER_CODEC", {cause});
  } finally {
    if (output.state !== "finalized") await output.cancel();
  }
}
