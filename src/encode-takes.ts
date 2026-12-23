import { EncodedPacket } from "mediabunny";
import { BLOCK, RATE, calibration, measuredDelay, packetLayout } from "./core/aac-timing.ts";

const config: AudioEncoderConfig = {
  codec:"mp4a.40.2", sampleRate:RATE, numberOfChannels:2, bitrate:192000,
};

// One continuous encode across all cuts. Sending each shot to its own encoder
// would insert another encoder delay at every join.
async function encode(pcm: Float32Array, leading: number, blocks: number, signal: AbortSignal) {
  const chunks: EncodedAudioChunk[] = [];
  let decoderConfig: AudioDecoderConfig | undefined;
  let error: unknown;
  let resume: (() => void) | undefined;
  const encoder = new AudioEncoder({
    error(cause) { error = cause; resume?.(); },
    output(chunk, meta) {
      if (meta?.decoderConfig) decoderConfig ??= meta.decoderConfig;
      chunks.push(chunk);
    },
  });
  const cancel = () => {
    if (encoder.state !== "closed") encoder.close();
    resume?.();
  };
  encoder.ondequeue = () => resume?.();
  signal.addEventListener("abort", cancel, {once:true});
  try {
    encoder.configure(config);
    const buffer = new Float32Array(2 * BLOCK);
    for (let i = 0; i < blocks; i++) {
      while (encoder.encodeQueueSize > 24 && !error && !signal.aborted) {
        await new Promise<void>(resolve => { resume = resolve; });
        resume = undefined;
      }
      signal.throwIfAborted();
      if (error) throw error;
      const start = i * BLOCK - leading;
      buffer.fill(0);
      if (start + BLOCK > 0 && start * 2 < pcm.length) {
        buffer.set(pcm.subarray(2 * Math.max(0,start), 2 * (start + BLOCK)), 2 * Math.max(0,-start));
      }
      const data = new AudioData({
        format:"f32", data:buffer, numberOfFrames:BLOCK, numberOfChannels:2,
        sampleRate:RATE, timestamp:Math.round(i * BLOCK * 1e6 / RATE),
      });
      try { encoder.encode(data); } finally { data.close(); }
    }
    await encoder.flush();
    if (error) throw error;
    if (decoderConfig?.codec !== config.codec || !decoderConfig?.description ||
        decoderConfig.numberOfChannels !== 2 || decoderConfig.sampleRate !== RATE || !chunks.length ||
        chunks.some((c,i) => !c.byteLength || Math.abs((c.timestamp-chunks[0].timestamp)*RATE/1e6 - i*BLOCK) > 1)) {
      throw new Error("Unexpected AAC packet timing or format");
    }
    return {chunks,decoderConfig};
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
  }
}

// Measure the actual encoder/decoder pair in this worker before reading any
// source audio. The test uses separate codec instances from the movie.
export async function aacDelay(signal: AbortSignal) {
  try {
    signal.throwIfAborted();
    if (!globalThis.AudioEncoder || !globalThis.AudioDecoder ||
        !(await AudioEncoder.isConfigSupported(config)).supported) throw new Error("No AAC encoder");
    const probe = calibration();
    const {chunks,decoderConfig} = await encode(probe,0,probe.length/(2*BLOCK),signal);
    const left = new Float32Array(chunks.length * BLOCK);
    let cursor = 0, error: unknown;
    const decoder = new AudioDecoder({
      error(cause) { error = cause; },
      output(data) {
        try {
          if (data.sampleRate !== RATE || data.numberOfChannels !== 2 || data.numberOfFrames !== BLOCK ||
              cursor >= left.length) throw new Error("Unexpected calibration format");
          data.copyTo(left.subarray(cursor,cursor+BLOCK), {planeIndex:0,format:"f32-planar"});
          cursor += BLOCK;
        } catch (cause) { error = cause; } finally { data.close(); }
      },
    });
    try {
      decoder.configure(decoderConfig);
      for (const chunk of chunks) decoder.decode(chunk);
      await decoder.flush();
      signal.throwIfAborted();
      if (error) throw error;
      if (cursor !== left.length) throw new Error("Incomplete calibration");
      return measuredDelay(probe,left);
    } finally { if (decoder.state !== "closed") decoder.close(); }
  } catch (cause) {
    signal.throwIfAborted();
    throw new Error("RENDER_AUDIO_CODEC", {cause});
  }
}

export async function encodeTakes(pcm: Float32Array, delay: number, signal: AbortSignal) {
  try {
    const {leading,discard,count,last} = packetLayout(pcm.length / 2, delay);
    // Extra trailing silence allows the encoder to finish its overlap window.
    const {chunks,decoderConfig} = await encode(pcm, leading, discard + count + 1, signal);
    signal.throwIfAborted();
    if (chunks.length < discard + count) throw new Error("Truncated AAC track");
    const packets = chunks.slice(discard,discard+count).map((chunk,i) => {
      const bytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);
      // Negative presentation time produces a single MP4 edit-list entry
      // that skips preroll. The last packet stops at the exact sample count.
      return new EncodedPacket(bytes, "key", (i-1)*BLOCK/RATE, (i === count-1 ? last : BLOCK)/RATE);
    });
    return {packets,decoderConfig};
  } catch (cause) {
    signal.throwIfAborted();
    throw new Error("RENDER_AUDIO_CODEC", {cause});
  }
}
