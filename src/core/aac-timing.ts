// AAC-LC emits 1024 samples per packet. Keep one complete preroll packet
// for the decoder's overlap window, even if the encoder reports zero delay.
export const BLOCK = 1024;
export const RATE = 48000;
const MAX_DELAY = 4 * BLOCK;

export function packetLayout(length: number, delay: number) {
  if (!Number.isInteger(delay) || delay < 0 || delay > MAX_DELAY ||
      !Number.isInteger(length) || length <= 0 || length > 120 * RATE) throw new Error("Invalid AAC timeline");
  const discard = Math.ceil(delay / BLOCK);
  const leading = (discard + 1) * BLOCK - delay;
  const count = 1 + Math.ceil(length / BLOCK);
  return {discard, leading, count, last:length - (count - 2) * BLOCK};
}

// The platform may trim encoder priming internally. Timestamps alone do
// not tell us where the sound starts. Use two different, low-level noise
// bursts in a throwaway encode; neither ever enters the user's track.
const marks = [2 * BLOCK, 6 * BLOCK];
const size = 512;
export function calibration() {
  const signal = new Float32Array(2 * 12 * BLOCK);
  let state = 17;
  for (const start of marks) {
    for (let i = start; i < start + size; i++) {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      signal[2 * i] = signal[2 * i + 1] = state / 2 ** 33 - .25;
    }
  }
  return signal;
}

export function measuredDelay(stereo: Float32Array, decodedLeft: Float32Array) {
  const offsets = marks.map(start => {
    let energy = 0, best = .55, offset = -1;
    for (let i = start; i < start + size; i++) energy += stereo[2 * i] ** 2;
    for (let lag = 0; lag <= MAX_DELAY && start + lag + size <= decodedLeft.length; lag++) {
      let dot = 0, power = 0;
      for (let i = start; i < start + size; i++) {
        const x = decodedLeft[i + lag];
        dot += stereo[2 * i] * x;
        power += x * x;
      }
      if (power < .1 * energy) continue;
      const correlation = dot / Math.sqrt(energy * power);
      if (correlation > best) { best = correlation; offset = lag; }
    }
    return offset;
  });
  if (offsets[0] < 0 || offsets[0] !== offsets[1]) throw new Error("AAC timing could not be verified");
  return offsets[0];
}
