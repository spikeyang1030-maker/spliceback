/** All positions are integer samples in mono 8 kHz PCM. */
export interface AudioAnchor {
  at: number;
  /** source position = at + offset */
  offset: number;
  score: number;
  ambiguous: boolean;
}

const FFT = 512;
const HOP = 80;
const RADIUS = 960; // 240 ms correlation window
const BANDS = [4, 10, 16, 22, 29, 37, 46, 56, 67, 79, 92, 107, 125, 146, 171, 200, 236];
const WORDS = 8; // 8 frames at 30 ms spacing, 32 bits each
const HISTORY = 3 * (WORDS - 1) + 5; // also read two frames on either side
const CENTER = FFT / 2 + 12 * HOP;
const QUERY_STEP = 10;
const KEY_BITS = 14;
const BUCKETS = 1 << KEY_BITS;
const MAX_BUCKET = 192;
const MAX_CHOICES = 4;

const hann = Float64Array.from({ length: FFT }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (FFT - 1)));
const cos = Float64Array.from({ length: FFT / 2 }, (_, i) => Math.cos(2 * Math.PI * i / FFT));
const sin = Float64Array.from({ length: FFT / 2 }, (_, i) => -Math.sin(2 * Math.PI * i / FFT));
const reverse = Uint16Array.from({ length: FFT }, (_, i) => {
  let result = 0;
  for (let bit = 1; bit < FFT; bit *= 2) result = result * 2 + Number((i & bit) !== 0);
  return result;
});

// Reuse FFT scratch and keep only the spectra needed for the next descriptor.
function spectrumReader() {
  const re = new Float64Array(FFT);
  const im = new Float64Array(FFT);
  return (pcm: Float32Array, start: number, bands: Float64Array) => {
    // Long digital pauses have the same floored spectrum in every band.
    let first = 0;
    while (first < FFT && pcm[start + first] === 0) first++;
    if (first === FFT) {
      bands.fill(Math.log(1e-7));
      return;
    }
    im.fill(0);
    for (let i = 0; i < FFT; i++) re[reverse[i]] = pcm[start + i] * hann[i];
    for (let half = 1; half < FFT; half *= 2) {
      const stride = FFT / (2 * half);
      for (let base = 0; base < FFT; base += 2 * half) {
        for (let i = base, k = 0; i < base + half; i++, k += stride) {
          const j = i + half;
          const r = re[j] * cos[k] - im[j] * sin[k];
          const s = re[j] * sin[k] + im[j] * cos[k];
          re[j] = re[i] - r;
          im[j] = im[i] - s;
          re[i] += r;
          im[i] += s;
        }
      }
    }
    for (let b = 0; b < 16; b++) {
      let power = 0;
      for (let k = BANDS[b]; k < BANDS[b + 1]; k++) power += re[k] ** 2 + im[k] ** 2;
      bands[b] = Math.log(power + 1e-7);
    }
  };
}

function fingerprints(pcm: Float32Array, step: number, progress: (ratio: number) => void) {
  const frames = Math.floor((pcm.length - FFT) / HOP) + 1;
  const count = Math.max(0, Math.floor((frames - HISTORY) / step) + 1);
  const bits = new Uint32Array(count * WORDS);
  const read = spectrumReader();
  const ring = Array.from({ length: HISTORY }, () => new Float64Array(16));
  for (let frame = 0; frame < frames; frame++) {
    if (frame % 4096 === 0) progress(frame / frames);
    read(pcm, frame * HOP, ring[frame % HISTORY]);
    const first = frame + 1 - HISTORY;
    if (first < 0 || first % step !== 0) continue;
    for (let word = 0; word < WORDS; word++) {
      const i = first + 3 * word;
      const before = ring[i % HISTORY], current = ring[(i + 2) % HISTORY], after = ring[(i + 4) % HISTORY];
      // Centre temporal differences to discount changes in overall gain.
      let mean = 0, value = 0;
      for (let b = 0; b < 16; b++) mean += after[b] - before[b];
      for (let b = 0; b < 16; b++) {
        if (after[b] - before[b] > mean / 16) value |= 1 << b;
        if (current[b] > current[(b + 15) % 16]) value |= 1 << (16 + b);
      }
      bits[first / step * WORDS + word] = value;
    }
  }
  return bits;
}

// Fixed random projections make the locality-sensitive hash reproducible.
let seed = 939;
const projections = Array.from({ length: 12 }, () =>
  Uint8Array.from({ length: KEY_BITS }, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed >>> 24;
  }));

function key(bits: Uint32Array, id: number, projection: Uint8Array) {
  let result = 0;
  for (let i = 0; i < KEY_BITS; i++) {
    const bit = projection[i];
    result = result * 2 + ((bits[id * WORDS + (bit >>> 5)] >>> (bit & 31)) & 1);
  }
  return result;
}

function build(bits: Uint32Array, progress: (ratio: number) => void) {
  const keys = new Uint16Array(bits.length / WORDS);
  return projections.map((projection, t) => {
    progress(t / projections.length);
    const starts = new Uint32Array(BUCKETS + 1);
    const ids = new Uint32Array(keys.length);
    for (let i = 0; i < keys.length; i++) {
      keys[i] = key(bits, i, projection);
      starts[keys[i]]++;
    }
    for (let k = 1; k <= BUCKETS; k++) starts[k] += starts[k - 1];
    for (let i = keys.length - 1; i >= 0; i--) ids[--starts[keys[i]]] = i;
    return { projection, ids, starts };
  });
}

function distance(a: Uint32Array, i: number, b: Uint32Array, j: number) {
  let count = 0;
  for (let w = 0; w < WORDS; w++) {
    // Count differing bits in parallel, folding pairs into nibbles and bytes.
    let x = a[i * WORDS + w] ^ b[j * WORDS + w];
    x -= (x >>> 1) & 0x55555555;
    x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
    count += Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
  }
  return count;
}

function candidates(tables: ReturnType<typeof build>, bits: Uint32Array, query: Uint32Array, q: number) {
  const choices: { id: number; cost: number }[] = [];
  for (const { projection, ids, starts } of tables) {
    const k = key(query, q, projection);
    const size = starts[k + 1] - starts[k];
    // Sample across oversized buckets so loops can't monopolize query time.
    const count = Math.min(size, MAX_BUCKET);
    for (let j = 0; j < count; j++) {
      const id = ids[starts[k] + Math.floor(j * size / count)];
      const cost = distance(bits, id, query, q);
      if (cost > 94 || (choices.length === MAX_CHOICES && cost >= choices[MAX_CHOICES - 1].cost)) continue;
      const near = choices.findIndex(c => Math.abs(c.id - id) < 2);
      if (near >= 0) {
        if (choices[near].cost <= cost) continue;
        choices.splice(near, 1);
      }
      let pos = choices.length;
      while (pos > 0 && choices[pos - 1].cost > cost) pos--;
      choices.splice(pos, 0, { id, cost });
      if (choices.length > MAX_CHOICES) choices.pop();
    }
  }
  return choices;
}

function correlation(source: Float32Array, s: number, mix: Float32Array, q: number, power: number, step: number) {
  let dot = 0, norm = 0;
  for (let i = 0; i < 2 * RADIUS; i += step) {
    const x = source[s + i];
    norm += x * x;
    dot += x * mix[q + i];
  }
  return norm && power ? Math.min(1, dot / Math.sqrt(norm * power)) : 0;
}

function windowPower(mix: Float32Array, q: number) {
  let power = 0, sparse = 0, phase = 0, sum = 0;
  for (let p = 0; p < 8; p++) {
    let norm = 0;
    for (let i = p; i < 2 * RADIUS; i += 8) {
      const y = mix[q + i];
      norm += y * y;
      sum += y;
    }
    power += norm;
    if (norm > sparse) {
      sparse = norm;
      phase = p;
    }
  }
  return { power, phase, sparse, variance: (power - sum ** 2 / (2 * RADIUS)) / (2 * RADIUS) };
}

function peak(source: Float32Array, s: number, mix: Float32Array, q: number, window: ReturnType<typeof windowPower>) {
  // Screen every integer lag within ±20 ms on a sparse set of samples.
  // Only full-window normalized correlation can accept an anchor.
  const { power, phase, sparse } = window;
  const left = Math.max(0, s - 2 * HOP), right = Math.min(source.length - 2 * RADIUS, s + 2 * HOP);
  let best = -1, pos = left;
  for (let i = left; i <= right; i++) {
    const score = correlation(source, i + phase, mix, q + phase, sparse, 8);
    if (score > best) {
      best = score;
      pos = i;
    }
  }
  return { offset: pos - q, score: correlation(source, pos, mix, q, power, 1) };
}

export function findAudioAnchors(source: Float32Array, mix: Float32Array, progress?: (ratio: number) => void): AudioAnchor[] {
  if (Math.min(source.length, mix.length) < FFT + (HISTORY - 1) * HOP) {
    progress?.(1);
    return [];
  }
  const bits = fingerprints(source, 1, r => progress?.(0.35 * r));
  const tables = build(bits, r => progress?.(0.35 + 0.1 * r));
  const query = fingerprints(mix, QUERY_STEP, r => progress?.(0.45 + 0.15 * r));
  const hits: AudioAnchor[] = [];
  let previous: number[] = [];
  for (let q = 0; q < query.length / WORDS; q++) {
    if (q % 128 === 0) progress?.(0.6 + 0.4 * q * WORDS / query.length);
    const at = CENTER + QUERY_STEP * HOP * q;
    const window = windowPower(mix, at - RADIUS);
    if (window.variance < 0.002 ** 2) continue;
    const matches = candidates(tables, bits, query, q).map(({ id }) =>
      peak(source, CENTER + id * HOP - RADIUS, mix, at - RADIUS, window));
    // A single LSH miss should not switch a vowel by a pitch period or turn
    // a duplicated phrase into a unique match. Recheck both prior offsets.
    for (const offset of previous) {
      const s = at + offset - RADIUS;
      if (s + 2 * RADIUS > source.length || matches.some(m => m.offset === offset)) continue;
      matches.push({ offset, score: correlation(source, s, mix, at - RADIUS, window.power, 1) });
    }
    matches.sort((a, b) => b.score - a.score);
    const best = matches[0];
    if (!best || best.score < 0.65) continue;
    const other = matches.find(m => m.score >= best.score - 0.04 && Math.abs(m.offset - best.offset) > HOP);
    previous = other ? [best.offset, other.offset] : [best.offset];
    hits.push({ at, ...best, ambiguous: !!other });
  }
  progress?.(1);
  return hits;
}
