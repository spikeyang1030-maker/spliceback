import { AudioSampleSink, BlobSource, EncodedPacketSink, Input, MP3, MP4, QTFF, WAVE } from "mediabunny";
import type { InputAudioTrack, InputVideoTrack } from "mediabunny";
import { frameRates } from "./core/timing.ts";
import type { Clip } from "./core/types.ts";

const RATE = 8000;
const LIMIT = 3600;
const MP3_DECODER_DELAY = 529;
class GuideError extends Error {}

async function camera(track: InputVideoTrack, name: string): Promise<Clip> {
  const timestamps: number[] = [];
  const sink = new EncodedPacketSink(track);
  for await (const packet of sink.packets(undefined, undefined, { metadataOnly:true })) {
    if (timestamps.length >= LIMIT * 120 || packet.timestamp >= LIMIT) throw new GuideError("AUDIO_LIMIT");
    timestamps.push(packet.timestamp);
  }
  timestamps.sort((a, b) => a - b); // B-frames arrive in decode order.
  const fps = frameRates(timestamps)[0];
  if (timestamps.length / fps > LIMIT) throw new GuideError("AUDIO_LIMIT");
  return { id:"camera", name, fps, frameCount:timestamps.length,
    width:await track.getDisplayWidth(), height:await track.getDisplayHeight() };
}

// Mediabunny applies the LAME delay to packet timestamps, but leaves end
// padding in the last packet. That padding can add a whole frame to the edit.
async function mp3Duration(file: File, track: InputAudioTrack, rate: number) {
  // Limit scanning even for a stream with missing or unreliable VBR metadata.
  const last = await new EncodedPacketSink(track).getPacket(LIMIT + 1, {metadataOnly:true});
  if (!last) throw new GuideError("AUDIO_DECODE");
  const count = Math.round((last.timestamp + last.duration) * rate);
  const priming = Math.round(-(await track.getFirstTimestamp()) * rate);
  if (!priming) return count / rate;
  // Read only the start of the first MPEG frame, skipping a leading ID3v2
  // tag. The 4-byte ID3 size uses seven bits per byte.
  let head = new Uint8Array(await file.slice(0, 192).arrayBuffer());
  const tag = (i: number) => String.fromCharCode(...head.subarray(i, i + 4));
  if (tag(0).startsWith("ID3")) {
    const pos = 10 + head.subarray(6,10).reduce((n, b) => n * 128 + b, 0);
    head = new Uint8Array(await file.slice(pos, pos + 192).arrayBuffer());
  }
  const mono = (head[3] >> 6) === 3, mpeg1 = (head[1] & 24) === 24;
  const xing = mpeg1 ? (mono ? 21 : 36) : (mono ? 13 : 21);
  if (!["Xing","Info"].includes(tag(xing))) return count / rate;
  const flags = head[xing+7];
  const lame = xing + 8 + (flags & 1 ? 4 : 0) + (flags & 2 ? 4 : 0) +
    (flags & 4 ? 100 : 0) + (flags & 8 ? 4 : 0);
  if (lame + 24 > head.length || !["LAME","Lavf","Lavc"].includes(tag(lame))) return count / rate;
  const delay = (head[lame+21] << 4) | (head[lame+22] >> 4);
  const padding = ((head[lame+22] & 15) << 8) | head[lame+23];
  if (delay + MP3_DECODER_DELAY !== priming) return count / rate;
  // The decoder's delay is already included in the leading trim.
  return (count - Math.max(0, padding - MP3_DECODER_DELAY)) / rate;
}

async function decode(track: InputAudioTrack, duration: number, progress?: (ratio: number) => void) {
  if (!(duration > 0 && Number.isFinite(duration))) throw new GuideError("AUDIO_DECODE");
  if (duration > LIMIT) throw new GuideError("AUDIO_LIMIT");
  const samples = new Float32Array(Math.round(duration * RATE));
  let data = new Float32Array(0);
  const rate = await track.getSampleRate();
  let end = -Infinity, lastProgress = 0;

  // Decode from the first packet, including preroll. Mediabunny expresses AAC
  // edit lists and MP3 Xing/LAME delay as negative presentation timestamps.
  for await (const block of new AudioSampleSink(track).samples()) {
    try {
      const { sampleRate, numberOfChannels: n, numberOfFrames: frames } = block;
      const start = Math.round(block.timestamp * sampleRate);
      if ((n !== 1 && n !== 2) || sampleRate !== rate || !Number.isSafeInteger(start) || start < end) {
        throw new GuideError("AUDIO_DECODE");
      }
      end = start + frames;
      if (data.length < n * frames) data = new Float32Array(n * frames);
      block.copyTo(data, { planeIndex:0, format:"f32" });

      // Average each 1/8000 s interval. Use integer ticks and split boundary
      // samples proportionally so 44.1 kHz never drifts across packet edges.
      // Leave gaps silent and discard priming and excess AAC tail padding.
      const tick = Math.max(0, start) * RATE;
      let index = Math.floor(tick / sampleRate);
      let remaining = (index + 1) * sampleRate - tick;
      for (let i = Math.max(0, -start) * n; i < frames * n && index < samples.length; i += n) {
        const value = (n === 1 ? data[i] : (data[i] + data[i+1]) / 2) / sampleRate;
        if (!Number.isFinite(value)) throw new GuideError("AUDIO_DECODE");
        const used = Math.min(remaining, RATE);
        samples[index] += value * used;
        remaining -= used;
        if (!remaining) {
          index++;
          const spill = RATE - used;
          if (spill && index < samples.length) samples[index] += value * spill;
          remaining = sampleRate - spill;
        }
      }
      const ratio = Math.min(.99, end / sampleRate / duration);
      if (ratio - lastProgress >= .005) {
        progress?.(ratio);
        lastProgress = ratio;
      }
    } finally { block.close(); }
  }
  if (!samples.length || end < Math.round(duration * rate) - 1) throw new GuideError("AUDIO_DECODE");
  progress?.(1);
  return samples;
}

/** Extract a zero-based, 8 kHz mono guide in a Worker without decoding video.
 * Camera: MP4/MOV with one AAC-LC track. Mix: uncompressed WAV or MP3.
 */
export async function readAudioGuide(file: File, role: "video" | "mix", progress?: (ratio:number) => void):
    Promise<{samples:Float32Array; duration:number; video?:Clip}> {
  const isVideo = role === "video";
  const input = new Input({ source:new BlobSource(file), formats:isVideo ? [MP4, QTFF] : [WAVE, MP3] });
  let error = isVideo ? "AUDIO_VIDEO" : "AUDIO_MIX";
  try {
    const format = await input.getFormat();
    const picture = isVideo ? await input.getPrimaryVideoTrack() : null;
    if (isVideo && !picture) throw new GuideError(error);
    error = isVideo ? "AUDIO_TRACK" : "AUDIO_MIX";
    const tracks = await input.getAudioTracks();
    if (tracks.length !== 1) throw new GuideError(error);
    const track = tracks[0];
    const codec = await track.getCodec();
    const channels = await track.getNumberOfChannels(), rate = await track.getSampleRate();
    const supported = format === WAVE ? codec?.startsWith("pcm-") :
      format === MP3 ? codec === "mp3" : codec === "aac" && (await track.getDecoderConfig())?.codec === "mp4a.40.2";
    if (!supported || (channels !== 1 && channels !== 2) || !(rate >= RATE && rate <= 192000)) {
      throw new GuideError(error);
    }
    if (!await track.canDecode()) throw new GuideError(globalThis.AudioDecoder ? error : "BROWSER");
    error = "AUDIO_DECODE";
    const video = picture ? await camera(picture, file.name) : undefined;
    const duration = format === MP3 ? await mp3Duration(file, track, rate) : await track.computeDuration();
    const samples = await decode(track, duration, progress);
    return { samples, duration, video };
  } catch (cause) {
    if (cause instanceof GuideError || cause instanceof Error &&
        ["SHORT", "START", "RATE", "VFR"].includes(cause.message)) throw cause;
    throw new GuideError(error, { cause });
  } finally { input.dispose(); }
}
