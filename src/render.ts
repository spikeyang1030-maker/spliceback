import {
  BlobSource, BufferTarget, Input, MP4, Mp4OutputFormat, Output, QTFF, Quality,
  VideoSampleSink, VideoSampleSource, WEBM,
} from "mediabunny";
import { validateEdit } from "./core/timing.ts";
import type { Clip, Edit } from "./core/types.ts";

interface Shot {
  clip: Clip;
  file: File;
  sourceStart: number;
  length: number;
}

function plan(edit: Edit, files: readonly File[]) {
  const {reference, sources, segments} = edit;
  if (segments.some(s => s.status !== "matched" || !s.match)) throw new Error("RENDER_MATCH");
  try { validateEdit(edit); } catch { throw new Error("RENDER_SOURCE"); }
  const {fps, frameCount} = reference;
  if (fps < 1 || fps > 60 || frameCount > 7200 || frameCount > 120 * fps) throw new Error("RENDER_LIMIT");
  if (files.length !== sources.length || sources.some((s,i) => files[i]?.name !== s.name)) {
    throw new Error("RENDER_SOURCE");
  }
  const byId = new Map(sources.map((clip,i) => [clip.id, {clip, file:files[i]}]));
  const shots: Shot[] = [];
  for (const {start, end, match} of segments) {
    const {sourceId, sourceStart} = match!;
    const previous = shots.at(-1);
    if (previous?.clip.id === sourceId && previous.sourceStart + previous.length === sourceStart) {
      previous.length += end - start; // No new seek for adjacent pieces of one take.
    } else {
      shots.push({...byId.get(sourceId)!, sourceStart, length:end - start});
    }
  }
  const {width,height} = shots[0].clip;
  if (width % 2 || height % 2 || width * height > 1920 * 1080 ||
      shots.some(({clip}) => clip.width !== width || clip.height !== height)) {
    throw new Error("RENDER_SIZE");
  }
  return {width, height, fps, frameCount, shots};
}

class SourceError extends Error {}

/** The caller borrows one frame until it asks for the next, or closes the iterator. */
async function* pictures({clip, file, sourceStart, length}: Shot, signal: AbortSignal) {
  signal.throwIfAborted();
  const input = new Input({formats:[MP4, QTFF, WEBM], source:new BlobSource(file)});
  const dispose = () => input.dispose();
  signal.addEventListener("abort", dispose, {once:true});
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video || !await video.canDecode()) throw new SourceError("RENDER_SOURCE");
    const sink = new VideoSampleSink(video);
    // samples() decodes from a keyframe and presents in display order, including B-frames.
    // Seek between frames. At <=60 fps the .005 s origin and .17 frame jitter allowed by
    // frameRates() sum to less than half a frame, so every source index rounds unambiguously.
    const seek = sourceStart ? (sourceStart - .5) / clip.fps : undefined;
    let next = sourceStart;
    for await (const sample of sink.samples(seek)) {
      try {
        signal.throwIfAborted();
        const index = Math.round(sample.timestamp * clip.fps);
        if (next === sourceStart && index < sourceStart) continue;
        if (index !== next) throw new SourceError("RENDER_SOURCE");
        if (sample.displayWidth !== clip.width || sample.displayHeight !== clip.height) {
          throw new SourceError("RENDER_SIZE");
        }
        // Avoid an RGB round trip unless the displayed picture differs from the coded frame.
        if (sample.rotation || sample.flip || sample.codedWidth !== clip.width || sample.codedHeight !== clip.height) {
          const picture = await sample.transform({alpha:"discard"});
          try { yield picture; } finally { picture.close(); }
        } else {
          yield sample;
        }
        if (++next === sourceStart + length) return;
      } finally { sample.close(); }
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

/** Render the confirmed takes only. The reference supplies the output clock, never media. */
export async function renderMovie(edit: Edit, files: readonly File[], progress: (fraction: number) => void,
                                  signal: AbortSignal): Promise<Blob> {
  signal.throwIfAborted();
  const {width, height, fps, frameCount, shots} = plan(edit, files);
  if (!globalThis.VideoDecoder || !globalThis.VideoEncoder) throw new Error("RENDER_CODEC");
  progress(0);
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
        if (frame % 6 === 0 || frame === frameCount) progress(frame / (frameCount + 1));
      }
    }
    signal.throwIfAborted();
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
