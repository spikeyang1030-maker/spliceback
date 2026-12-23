import { AudioSampleSink, BlobSource, Input, MP4, QTFF } from "mediabunny";
import type { Clip } from "./core/types.ts";
import { inspectMix } from "./media.ts";

const RATE = 48000;
type Shot = {clip: Clip; file: File; sourceStart: number; length: number};
type Cut = Shot & {offset: number; count: number};

// 44.1 -> 48 kHz advances by exactly 147/160 of an input sample. Tabulate
// a short windowed sinc for each phase, normalized to preserve DC gain.
const RADIUS = 8;
const filters = Array.from({length:160}, (_, phase) => {
  const taps = Array.from({length:2 * RADIUS}, (_, i) => {
    const x = Math.PI * (i + 1 - RADIUS - phase / 160);
    return x === 0 ? 1 : Math.sin(x) / x * (.5 + .5 * Math.cos(x / RADIUS));
  });
  const sum = taps.reduce((a, b) => a + b);
  return taps.map(tap => tap / sum);
});

async function copyCut(sink: AudioSampleSink, cut: Cut, rate: number, channels: number,
                       pcm: Float32Array, signal: AbortSignal, advance: (count: number) => void) {
  const {sourceStart, length, clip, offset, count} = cut;
  const inPoint = sourceStart * rate / clip.fps;
  const first = Math.round(inPoint);
  // At 24 fps, an odd-numbered frame starts halfway between 44.1 kHz
  // samples. Keep that fractional phase when mapping onto the 48 kHz grid.
  const initialPhase = Math.round((inPoint - first) * 160);
  const end = Math.round((sourceStart + length) * rate / clip.fps);
  const radius = rate === RATE ? 0 : RADIUS;
  let data = new Float32Array(0);
  let cursor = first, carry = 0, written = 0;

  // AudioSampleSink seeks with AAC preroll. Select by presentation timestamp
  // so negative priming and trailing padding never become part of the take.
  for await (const block of sink.samples(first / rate, end / rate)) {
    try {
      signal.throwIfAborted();
      const start = Math.round(block.timestamp * rate);
      if (block.sampleRate !== rate || block.numberOfChannels !== channels ||
          !Number.isSafeInteger(start) || start > cursor || (cursor !== first && start !== cursor)) {
        throw new Error("Discontinuous source audio");
      }
      const frames = Math.min(start + block.numberOfFrames, end) - cursor;
      if (frames <= 0) continue;
      const size = (carry + frames) * channels;
      if (data.length < size) {
        const larger = new Float32Array((block.numberOfFrames + 2 * radius) * channels);
        larger.set(data);
        data = larger;
      }
      block.copyTo(data.subarray(carry * channels), {
        planeIndex:0, format:"f32", frameOffset:cursor - start, frameCount:frames,
      });
      const base = cursor - carry;
      cursor += frames;
      const previous = written;
      while (written < count) {
        const ticks = written * 147 + initialPhase;
        const position = rate === RATE ? written : Math.floor(ticks / 160);
        const pos = first + position;
        if (cursor < end && pos + radius >= cursor) break;
        // Hold the endpoint for fractional frame rounding and interpolation.
        // Never interpolate across a cut or borrow the next shot's samples.
        let left = 0, right = 0;
        if (rate === RATE) {
          const i = (Math.min(pos, end - 1) - base) * channels;
          left = data[i];
          right = data[i + channels - 1];
        } else {
          const taps = filters[ticks - position * 160];
          for (let j = 0; j < taps.length; j++) {
            const index = Math.max(first, Math.min(end - 1, pos + j + 1 - radius));
            const i = (index - base) * channels;
            left += data[i] * taps[j];
            right += data[i + channels - 1] * taps[j];
          }
        }
        if (!Number.isFinite(left) || !Number.isFinite(right)) throw new Error("Invalid source audio");
        const out = (offset + written++) * 2;
        pcm[out] = left;
        pcm[out+1] = right;
      }
      if (written > previous) advance(written - previous);
      if (cursor === end && written === count) return;
      // Only the filter's overlap needs to survive the packet boundary.
      carry = Math.min(2 * radius, cursor - first);
      data.copyWithin(0, size - carry * channels, size);
    } finally { block.close(); }
  }
  throw new Error("Incomplete source audio");
}

/** Decode only selected camera ranges, in a worker, to interleaved stereo.
 * Round cumulative video boundaries so fractional frame rates never drift. */
export async function takePcm(shots: readonly Shot[], fps: number, signal: AbortSignal,
                              progress: (fraction: number) => void): Promise<Float32Array> {
  signal.throwIfAborted();
  const groups = new Map<File, Cut[]>();
  let frames = 0, total = 0;
  for (const shot of shots) {
    const {clip, file, sourceStart, length} = shot;
    if (clip.fps !== fps || !Number.isSafeInteger(sourceStart) || sourceStart < 0 ||
        !Number.isSafeInteger(length) || length < 1 || sourceStart + length > clip.frameCount) {
      throw new Error("RENDER_AUDIO");
    }
    const offset = total;
    frames += length;
    total = Math.round(frames * RATE / fps);
    const cuts = groups.get(file) ?? [];
    cuts.push({...shot, offset, count:total - offset});
    groups.set(file, cuts);
  }
  if (!(fps >= 1 && fps <= 60 && frames > 0 && frames <= 120 * fps)) throw new Error("RENDER_AUDIO");
  const pcm = new Float32Array(2 * total);
  let done = 0, last = 0;
  function advance(count: number) {
    done += count;
    if (done / total - last >= .005 || done === total) {
      last = done / total;
      progress(last);
    }
  }
  for (const [file, cuts] of groups) {
    signal.throwIfAborted();
    const mix = await inspectMix(file, cuts[0].clip);
    signal.throwIfAborted();
    if (mix.status !== "ready") throw new Error("RENDER_AUDIO");
    const input = new Input({formats:[MP4, QTFF], source:new BlobSource(file)});
    const dispose = () => input.dispose();
    signal.addEventListener("abort", dispose, {once:true});
    try {
      const track = await input.getPrimaryAudioTrack();
      if (!track || !await track.canDecode()) throw new Error("Cannot decode source audio");
      const sink = new AudioSampleSink(track);
      for (const cut of cuts) {
        signal.throwIfAborted();
        await copyCut(sink, cut, mix.sampleRate, mix.channels, pcm, signal, advance);
      }
    } catch (cause) {
      signal.throwIfAborted();
      throw new Error("RENDER_AUDIO", {cause});
    } finally {
      signal.removeEventListener("abort", dispose);
      input.dispose();
    }
  }
  signal.throwIfAborted();
  return pcm;
}
