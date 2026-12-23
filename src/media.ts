import { BlobSource, EncodedPacketSink, Input, MP4, QTFF, WEBM, VideoSampleSink } from "mediabunny";
import { GRID_H, GRID_W, STRIDE } from "./core/types.ts";
import type { Clip, Still, Track } from "./core/types.ts";
import { frameRates } from "./core/timing.ts";
import { DetailSampler, DETAIL_STRIDE } from "./core/detail.ts";
import { checkMix } from "./core/mix.ts";
import type { Mix } from "./core/mix.ts";
import { coversPicture } from "./core/presentation.ts";

/** Recheck on reopen too. A saved session cannot opt into audio or supply
 * track metadata. Failure here must never prevent recovering the picture. */
export async function inspectMix(file: File, reference: Clip): Promise<Mix> {
  const input = new Input({ formats: [MP4, QTFF, WEBM], source: new BlobSource(file) });
  try {
    const tracks = await input.getAudioTracks();
    if (!tracks.length) return {status:"silent"};
    if (tracks.length > 1) return {status:"multiple"};
    const audio = tracks[0];
    if (await audio.getCodec() !== "aac") return {status:"unsupported"};
    const config = await audio.getDecoderConfig();
    const sink = new EncodedPacketSink(audio);
    const duration = reference.frameCount / reference.fps;
    const mix = await checkMix(config?.codec, await audio.getNumberOfChannels(), await audio.getSampleRate(),
      duration, sink.packets(undefined, undefined, { metadataOnly:true }));
    if (mix.status === "ready" && !await coversPicture(file, duration, mix.sampleRate)) return {status:"timing"};
    return mix;
  } catch {
    return {status:"unknown"};
  } finally { input.dispose(); }
}

/** A saved project already contains the user's decisions. Verify the timing
 * against packet metadata, then rebuild only the reference filmstrip. */
export async function reopen(file: File, clip: Clip, stills?: Still[]): Promise<void> {
  const input = new Input({ formats: [MP4, QTFF, WEBM], source: new BlobSource(file) });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video || !(await video.canDecode())) throw new Error("CODEC");
    if (await video.getDisplayWidth() !== clip.width || await video.getDisplayHeight() !== clip.height) {
      throw new Error("SESSION_FILES");
    }
    const timestamps: number[] = [];
    const sink = new EncodedPacketSink(video);
    for await (const packet of sink.packets(undefined, undefined, { metadataOnly:true })) {
      if (timestamps.length >= clip.frameCount) throw new Error("SESSION_FILES");
      timestamps.push(packet.timestamp);
    }
    // B-frames may arrive in decode order.
    timestamps.sort((a,b) => a-b);
    if (timestamps.length !== clip.frameCount || !frameRates(timestamps).includes(clip.fps)) {
      throw new Error("SESSION_FILES");
    }
    if (!stills) return;
    const frames = new VideoSampleSink(video);
    const canvas = new OffscreenCanvas(GRID_W * 12, GRID_H * 12);
    const context = canvas.getContext("2d", { willReadFrequently:true, alpha:false });
    if (!context) throw new Error("BROWSER");
    const stride = Math.max(1, Math.round(.2 * clip.fps), Math.ceil(clip.frameCount / 256));
    const points = timestamps.filter((_,i) => !(i % stride)).map(t => t + .25 / clip.fps);
    for await (const sample of frames.samplesAtTimestamps(points)) {
      if (!sample) continue;
      try {
        sample.draw(context, 0, 0, canvas.width, canvas.height);
        stills.push({
          frame: Math.round((sample.timestamp - timestamps[0]) * clip.fps),
          image: context.getImageData(0,0,canvas.width,canvas.height),
        });
      } finally { sample.close(); }
    }
  } finally { input.dispose(); }
}

/** Decode once, in display order. Keep signatures only, never the high-resolution frames. */
export async function decode(file: File, id: string, budget: number, progress: (fraction: number) => void,
                             stills?: Still[]): Promise<Track & { rates: number[] }> {
  if (!globalThis.VideoDecoder || !globalThis.OffscreenCanvas) throw new Error("BROWSER");
  const input = new Input({ formats: [MP4, QTFF, WEBM], source: new BlobSource(file) });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video || !(await video.canDecode())) throw new Error("CODEC");
    const duration = await video.getDurationFromMetadata() ?? await video.computeDuration();
    // Direct VideoFrame -> 16×9 can sample just a few pixels per cell even at
    // high smoothing quality. Pool a dense, normalized grid instead. This keeps
    // differently sized proxies comparable without reading full-size frames.
    const scale = 12, w = GRID_W * scale, h = GRID_H * scale;
    const ctx = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true, alpha: false });
    if (!ctx) throw new Error("BROWSER");
    ctx.imageSmoothingQuality = "high";
    const sink = new VideoSampleSink(video);
    const timestamps: number[] = [];
    const pages: Uint8Array[] = [];
    const cells = GRID_W * GRID_H;
    const previous = new Float32Array(cells);
    const deltas: Int8Array[] = [];
    const details: Uint8Array[] = [];
    const sampler = new DetailSampler();
    const batch = 512;
    let width = 0, height = 0;
    for await (const sample of sink.samples()) {
      try {
        const i = timestamps.length;
        if (i >= budget) throw new Error("LIMIT");
        if (!i) {
          width = sample.displayWidth;
          height = sample.displayHeight;
        }
        if (width !== sample.displayWidth || height !== sample.displayHeight) throw new Error("SIZE");
        sample.draw(ctx, 0, 0, w, h);
        const image = ctx.getImageData(0, 0, w, h);
        const rgba = image.data;
        if (stills && stills.length < 256 && sample.timestamp >= stills.length * Math.max(0.2, duration / 256)) {
          stills.push({frame: i, image});
        }
        if (i % batch === 0) {
          pages.push(new Uint8Array(batch * STRIDE));
          deltas.push(new Int8Array(batch * cells));
          details.push(new Uint8Array(batch * DETAIL_STRIDE));
        }
        sampler.sample(rgba, details[details.length - 1], (i % batch) * DETAIL_STRIDE);
        const page = pages[pages.length - 1];
        let j = (i % batch) * STRIDE;
        for (let y = 0; y < h; y += scale) {
          for (let x = 0; x < w; x += scale) {
            let r = 0, g = 0, b = 0;
            for (let row = 0; row < scale; row++) {
              let p = 4 * ((y + row) * w + x);
              for (let k = 0; k < scale; k++, p += 4) {
                r += rgba[p];
                g += rgba[p+1];
                b += rgba[p+2];
              }
            }
            const area = scale * scale;
            const cell = (y / scale) * GRID_W + x / scale;
            const mean = (r + g + b) / (3 * area);
            const delta = Math.max(-2, Math.min(2, mean - previous[cell]));
            if (i) deltas[deltas.length - 1][(i % batch) * cells + cell] = Math.round(delta * 32);
            previous[cell] = mean;
            page[j++] = Math.round(r / area);
            page[j++] = Math.round(g / area);
            page[j++] = Math.round(b / area);
          }
        }
        timestamps.push(sample.timestamp);
        if (i % 24 === 0 && duration > 0) progress(Math.min(0.99, sample.timestamp / duration));
      } finally {
        sample.close();
      }
    }
    const rates = frameRates(timestamps);
    const frameCount = timestamps.length;
    const pixels = new Uint8Array(frameCount * STRIDE);
    const motion = new Int8Array(frameCount * cells);
    const detail = new Uint8Array(frameCount * DETAIL_STRIDE);
    pages.forEach((p,i) => {
      const offset = i * batch * STRIDE;
      pixels.set(p.subarray(0, pixels.length - offset), offset);
      const first = i * batch * cells;
      motion.set(deltas[i].subarray(0, motion.length - first), first);
      const base = i * batch * DETAIL_STRIDE;
      detail.set(details[i].subarray(0, detail.length - base), base);
    });
    progress(1);
    return { id, name: file.name, rates, fps: rates[0], frameCount, width, height, pixels, motion, detail };
  } finally {
    input.dispose();
  }
}
