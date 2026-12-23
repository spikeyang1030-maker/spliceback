import assert from "node:assert/strict";
import { test } from "node:test";
import { matchTimeline } from "../src/core/match.ts";
import { GRID_W, STRIDE, type Segment, type Track } from "../src/core/types.ts";

function track(id: string, pixels: Uint8Array): Track {
  return { id, name: id, width: 1280, height: 720, fps: 30, frameCount: pixels.length / STRIDE, pixels };
}

// Smoothly varying, correlated neighbours are more demanding than replacing
// each frame with fresh random bytes. Phase and motion differ in each take.
function movie(id: string, frames: number, phase: number) {
  const pixels = new Uint8Array(frames * STRIDE);
  for (let t = 0; t < frames; t++) {
    for (let i = 0; i < STRIDE; i++) {
      const x = Math.floor(i / 3) % GRID_W;
      const y = Math.floor(i / (3 * GRID_W));
      const c = i % 3;
      pixels[t * STRIDE + i] = 120
        + 43 * Math.sin(x / 3 + t * 0.04 + phase)
        + 36 * Math.cos(y / 2 - t * 0.073 - phase * c)
        + 27 * Math.sin((x + y) * 0.8 + t * 0.09 * phase + c);
    }
  }
  return track(id, pixels);
}

function join(...parts: [Track, number, number][]) {
  const pixels = new Uint8Array(parts.reduce((n, [, a, b]) => n + (b - a) * STRIDE, 0));
  let pos = 0;
  for (const [source, start, end] of parts) {
    pixels.set(source.pixels.subarray(start * STRIDE, end * STRIDE), pos);
    pos += (end - start) * STRIDE;
  }
  return track("edit", pixels);
}

function cuts(segments: Segment[]) {
  return segments.map(s => [s.start, s.end, s.status, s.match?.sourceId ?? null, s.match?.sourceStart ?? null]);
}

const a = movie("a", 220, 1.3);
const b = movie("b", 180, 3.1);
const other = movie("other", 110, 5.7);

test("hard cuts, same-source jumps, repeated inserts and exact last frame", () => {
  const ref = join([a, 190, 220], [a, 12, 44], [b, 0, 5], [a, 12, 44], [b, 143, 180]);
  assert.deepEqual(cuts(matchTimeline(ref, [a, b])), [
    [0, 30, "matched", "a", 190],
    [30, 62, "matched", "a", 12],
    [62, 67, "matched", "b", 0],
    [67, 99, "matched", "a", 12],
    [99, 136, "matched", "b", 143],
  ]);
});

const pan = track("pan", Uint8Array.from({ length: 160 * STRIDE }, (_, i) =>
  120 + 55 * Math.sin((i % STRIDE) * 0.2 + Math.floor(i / STRIDE) * 0.005)));

test("a one-frame jump inside a clean, slow pan preserves both offsets", () => {
  const ref = join([pan, 0, 30], [pan, 31, 61]);
  assert.deepEqual(cuts(matchTimeline(ref, [pan])), [[0, 30, "matched", "pan", 0], [30, 60, "matched", "pan", 31]]);
});

test("a cut after a slow pan keeps its first frame at every position in a block", () => {
  // Neighbouring offsets in the pan can fill the entire window shortlist.
  // At the last frame of a block the first new probe is in the next one.
  for (let cut = 24; cut < 36; cut++) {
    const ref = join([pan, 8, 8 + cut], [a, 17, 64]);
    assert.deepEqual(cuts(matchTimeline(ref, [pan, a])), [
      [0, cut, "matched", "pan", 8],
      [cut, cut + 47, "matched", "a", 17],
    ]);
  }
});

test("calibration can remove a cut, retaining scores and alternatives for the whole run", () => {
  // Opposite patterns have identical tile averages. A one-level shift in
  // those averages retrieves the next offset until full-frame calibration.
  const stripes = (id: string, contrast: number) => track(id,
    Uint8Array.from({ length: 61 * STRIDE }, (_, i) =>
      95 + Math.floor(i / STRIDE) + (Math.floor(i / 3) % 2 ? contrast : -contrast)));
  const original = stripes("original", 27);
  const sources = [original, ...Array.from({ length: 7 }, (_, i) => stripes("other-" + i, -27))];
  const ref = join([original, 0, 60]);
  for (let i = 0; i < 24 * STRIDE; i++) {
    const cell = Math.floor(i / 3);
    if (cell % 4 === 0 && Math.floor(cell / GRID_W) % 3 === 0) ref.pixels[i] += 12;
  }
  const segments = matchTimeline(ref, sources);
  assert.deepEqual(cuts(segments), [[0, 60, "matched", "original", 0]]);
  assert.equal(segments[0].match?.score, 1 - (24 / 60) / 32);
  const [alt] = segments[0].alternatives;
  assert.equal(segments[0].alternatives.length, 1);
  assert.equal(alt.sourceId, "original");
  assert.equal(alt.sourceStart, 1);
  assert.ok(Math.abs(alt.score - (1 - (24 * 22 / 12 + 36) / 60 / 32)) < 1e-12);
});

test("noisy export with lower caption and a non-aligned cut", () => {
  const ref = join([b, 60, 113], [a, 0, 131]);
  let state = 7;
  for (let i = 0; i < ref.pixels.length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const cell = Math.floor((i % STRIDE) / 3);
    const overlay = cell >= 7 * GRID_W && (cell % GRID_W) > 3 && (cell % GRID_W) < 12;
    ref.pixels[i] = overlay ? 243 : ref.pixels[i] + (state % 9) - 4;
  }
  const segments = matchTimeline(ref, [a, other, b]);
  assert.deepEqual(cuts(segments), [[0, 53, "matched", "b", 60], [53, 184, "matched", "a", 0]]);
  assert.ok(segments.every(s => s.match && s.match.score < 1 && s.match.score > 0.7));
});

test("rejects unseen footage, black even if present in sources, and isolated black frames", () => {
  const black = track("black", new Uint8Array(40 * STRIDE));
  const ref = join([other, 10, 20], [a, 4, 25], [black, 0, 1], [a, 26, 65], [black, 0, 28], [other, 2, 88]);
  assert.deepEqual(cuts(matchTimeline(ref, [black, a, b])), [
    [0, 10, "missing", null, null],
    [10, 31, "matched", "a", 4],
    [31, 32, "missing", null, null],
    [32, 71, "matched", "a", 26],
    [71, 185, "missing", null, null],
  ]);
});

test("equal segments at different positions and in another file require review", () => {
  const reel = join([a, 10, 57], [b, 0, 21], [a, 10, 57]);
  reel.id = "reel";
  const ref = join([a, 10, 57]);
  for (const sources of [[reel], [reel, a]]) {
    const result = matchTimeline(ref, sources);
    assert.deepEqual(cuts(result), [[0, 47, "ambiguous", null, null]]);
    assert.deepEqual(result[0].alternatives.map(c => c.sourceId + "/" + c.sourceStart).sort(),
      sources.length > 1 ? ["a/10", "reel/0", "reel/68"] : ["reel/0", "reel/68"]);
  }
});

test("small rounding differences do not disambiguate independently encoded copies", () => {
  const ref = join([a, 22, 82]);
  const copy = track("copy", a.pixels.map((v, i) => v + (i % 4 === 0 ? 1 : 0)));
  const segments = matchTimeline(ref, [copy, a]);
  assert.deepEqual(cuts(segments), [[0, 60, "ambiguous", null, null]]);
  assert.deepEqual(segments[0].alternatives.map(c => c.sourceId).sort(), ["a", "copy"]);
});

test("no matches for empty inputs or too little evidence", () => {
  assert.deepEqual(matchTimeline(track("empty", new Uint8Array()), [a]), []);
  assert.deepEqual(cuts(matchTimeline(a, [])), [[0, 220, "missing", null, null]]);
  assert.deepEqual(cuts(matchTimeline(join([a, 4, 6]), [a])), [[0, 2, "missing", null, null]]);
});

test("a long still has no reliable timing and does not invent extra cuts", () => {
  const still = track("still", new Uint8Array(512 * STRIDE));
  for (let t = 0; t < still.frameCount; t++) still.pixels.set(a.pixels.subarray(0, STRIDE), t * STRIDE);
  const ref = join([still, 0, 512]);
  assert.deepEqual(cuts(matchTimeline(ref, [still])), [[0, 512, "ambiguous", null, null]]);
  const result = matchTimeline(ref, [still, { ...still, id: "duplicate" }]);
  assert.deepEqual(cuts(result), [[0, 512, "ambiguous", null, null]]);
  assert.deepEqual(result[0].alternatives.map(c => c.sourceId).sort(), ["duplicate", "still"]);
});

test("visually unrelated low-contrast noise gives no candidates", () => {
  const noise = (id: string, seed: number) => track(id, Uint8Array.from({ length: 100 * STRIDE }, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return 120 + seed % 17;
  }));
  assert.deepEqual(matchTimeline(noise("ref", 31), [noise("s", 91)]),
    [{ start: 0, end: 100, status: "missing", match: null, alternatives: [] }]);
});

test("every result covers the edit once and every offered range fits its source", () => {
  const sources = [a, b, { ...b, id: "copy" }];
  const ref = join([a, 0, 89], [b, 0, 180], [other, 50, 104], [a, 146, 220]);
  let progress = -1;
  const segments = matchTimeline(ref, sources, fraction => {
    assert.ok(fraction >= progress && fraction >= 0 && fraction <= 1);
    progress = fraction;
  });
  assert.equal(progress, 1);
  let cursor = 0;
  for (const s of segments) {
    assert.equal(s.start, cursor);
    assert.ok(s.end > cursor);
    assert.equal(s.match !== null, s.status === "matched");
    for (const alt of [...s.alternatives, ...(s.match ? [s.match] : [])]) {
      const source = sources.find(x => x.id === alt.sourceId);
      assert.ok(source && alt.sourceStart >= 0 && alt.sourceStart + s.end - s.start <= source.frameCount);
      assert.ok(alt.score >= 0 && alt.score <= 1);
    }
    cursor = s.end;
  }
  assert.equal(cursor, ref.frameCount);
});

if (process.env.SPLICEBACK_BENCH === "1") {
  test("120,000-frame synthetic workload", t => {
    const sources = Array.from({ length: 6 }, (_, i) => movie("source-" + i, 17_000, 1.31 + i * 0.823));
    const parts: [Track, number, number][] = Array.from({ length: 60 }, (_, i) => {
      const start = i * 1777 % 16_700;
      return [sources[i % 6], start, start + 300];
    });
    const ref = join(...parts);
    const expected = parts.map(([source, start], i) => [i * 300, (i + 1) * 300, "matched", source.id, start]);
    for (let run = 0; run < 3; run++) {
      const begin = performance.now();
      const actual = matchTimeline(ref, sources);
      const elapsed = performance.now() - begin;
      t.diagnostic("Index + match " + elapsed.toFixed(1) + " ms");
      assert.deepEqual(cuts(actual), expected);
    }
  });
}
