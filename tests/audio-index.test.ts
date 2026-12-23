import assert from "node:assert/strict";
import { test } from "node:test";
import { findAudioAnchors } from "../src/core/audio-index.ts";

function noise(samples: number, seed = 37) {
  return Float32Array.from({ length: samples }, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed / 2 ** 32 - 0.5) * 0.5;
  });
}

test("off-grid reordered clips survive gain changes and a quiet music bed", () => {
  const source = noise(12 * 8000);
  const starts = [58321, 7897, 33336];
  const length = 16000;
  const mix = Float32Array.from({ length: starts.length * length }, (_, i) => {
    const take = Math.floor(i / length);
    return (0.45 + 0.3 * take) * source[starts[take] + i % length] + 0.009 * Math.sin(0.26 * i);
  });
  const updates: number[] = [];
  const hits = findAudioAnchors(source, mix, p => updates.push(p));
  assert.equal(updates.at(-1), 1);
  assert.ok(updates.every((p, i) => p >= (updates[i - 1] ?? 0) && p <= 1));
  assert.ok(hits.every((h, i) => h.at > (hits[i - 1]?.at ?? 0) && h.score >= 0.65 && h.score <= 1));
  for (const [i, start] of starts.entries()) {
    // Exclude windows straddling a cut, where either side can dominate.
    const inside = hits.filter(h => h.at >= length * i + 960 && h.at <= length * (i + 1) - 960);
    assert.ok(inside.length >= 10);
    assert.ok(inside.every(h => h.offset === start - i * length && !h.ambiguous));
  }
});

test("both copies of an excerpt are recognized even at different hop phases", () => {
  const source = noise(8 * 8000);
  source.set(source.subarray(0, 24000), 32037);
  const hits = findAudioAnchors(source, source.slice(0, 24000));
  assert.ok(hits.length > 20);
  assert.ok(hits.every(h => h.ambiguous && (h.offset === 0 || h.offset === 32037)));
});

test("oversized buckets from a long loop retain ambiguity", () => {
  const loop = noise(800);
  const source = Float32Array.from({ length: 800 * 500 }, (_, i) => loop[i % loop.length]);
  const hits = findAudioAnchors(source, source.slice(0, 24000));
  assert.ok(hits.length > 20);
  assert.ok(hits.every(h => h.ambiguous));
});

test("a previous offset does not supply evidence in a silent gap or a replacement clip", () => {
  const source = noise(64000);
  source.fill(0, 16000, 32000);
  const mix = source.slice();
  mix.set(noise(16000, 71), 32000);
  const hits = findAudioAnchors(source, mix);
  assert.ok(hits.some(h => h.at < 16000));
  assert.ok(hits.some(h => h.at > 48000));
  assert.ok(hits.every(h => h.at < 16000 + 960 || h.at > 48000 - 960));
});

test("short, silent, constant and unrelated audio give no match", () => {
  const source = noise(32000);
  const empty = new Float32Array(0);
  for (const mix of [empty, source.slice(0, 1900), new Float32Array(32000), source.map(() => 0.05), noise(32000, 9)]) {
    assert.deepEqual(findAudioAnchors(source, mix), []);
  }
  assert.deepEqual(findAudioAnchors(empty, source), []);
});
