import { sourceColor, convert170To709 } from "./core/render-color.ts";
import { pack709 } from "./core/pack-709.ts";
import {
  BlobSource, BufferTarget, EncodedAudioPacketSource, Input, MP4, Mp4OutputFormat, Output, QTFF, Quality,
  VideoSample, VideoSampleSink, VideoSampleSource, WEBM,
} from "mediabunny";
import { aacDelay, encodeTakes } from "./encode-takes.ts";
import { takePcm } from "./take-pcm.ts";
import { mp4Limit } from "./core/recut.ts";
import { roughCutPlan } from "./core/rough-cut.ts";
import { validateEdit } from "./core/timing.ts";
import type { Clip, Edit } from "./core/types.ts";

interface Shot {
  clip: Clip;
  file: File;
  sourceStart: number;
  length: number;
  assume601?: boolean;
  target709?: {width: number; height: number};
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
  if (files.length !== media.length || media.some((s,i) => files[i]?.name !== s.name)) {
    throw new Error("RENDER_SOURCE");
  }
  const byId = new Map(media.map((clip,i) => [clip.id, {clip, file:files[i]}]));
  const shots: Shot[] = [];
  for (const {start, end, match} of segments) {
    // Only the rough cut permits fallback. Keep the reference clock for
    // every unlinked interval, including shots with ranked alternatives.
    const sourceId = match?.sourceId ?? reference.id;
    const sourceStart = match?.sourceStart ?? start;
    const previous = shots.at(-1);
    if (previous?.clip.id === sourceId && previous.sourceStart + previous.length === sourceStart) {
      previous.length += end - start; // No new seek for adjacent pieces of one take.
    } else {
      const input = byId.get(sourceId)!;
      // A rotated take can decode through RGB. Give every landscape shot
      // the same output range, even after the final gap has been linked.
      shots.push({...input, sourceStart, length:end - start,
        target709: wide ?? (edit.portrait ? input.clip : undefined)});
    }
  }
  const {fps, frameCount} = reference;
  const {width,height} = wide ?? shots[0].clip;
  return {width, height, fps, frameCount, shots};
}

class SourceError extends Error {}

// AVC exports signal one matrix for the whole movie. Plan from just the
// used takes so changing the first cut cannot recolour the remaining ones.
async function planColor(shots: Shot[], signal: AbortSignal) {
  const profiles = new Set<string | null>();
  const untagged = new Set<File>();
  let transform = false;
  for (const file of new Set(shots.map(shot => shot.file))) {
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
  const normalize = !profiles.has(null) && (profiles.size > 1 || transform);
  for (const shot of shots) {
    shot.assume601 = untagged.has(shot.file);
    if (normalize) shot.target709 ??= shot.clip;
  }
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
        if (target709 && (clip.width!==target709.width || clip.height!==target709.height ||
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
          if (sample.colorSpace.primaries === "smpte170m" &&
              (sample.colorSpace.transfer === "smpte170m" || sample.colorSpace.transfer === "bt709")) {
            convert170To709(pixels);
          }
          const picture=new VideoSample(pack709(pixels,drawWidth,height,width),{
            format:"I420",codedWidth:width,codedHeight:height,timestamp:sample.timestamp,duration:sample.duration,
            colorSpace:{primaries:"bt709",transfer:"bt709",matrix:"bt709",fullRange:false},
          });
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

/** Silent, original-timing preview. Files start with the portrait reference. */
export async function renderRoughCut(edit: Edit, files: readonly File[], progress: (fraction: number) => void,
                                     signal: AbortSignal): Promise<Blob> {
  signal.throwIfAborted();
  return encode(plan(edit, files, true), progress, signal, false);
}

async function encode({width, height, fps, frameCount, shots}: ReturnType<typeof plan>,
                      progress: (fraction: number) => void, signal: AbortSignal, sourceSound: boolean): Promise<Blob> {
  if (!globalThis.VideoDecoder || !globalThis.VideoEncoder) throw new Error("RENDER_CODEC");
  progress(0);
  await planColor(shots,signal);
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
    for (const shot of shots) {
      for await (const picture of pictures(shot, signal)) {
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
