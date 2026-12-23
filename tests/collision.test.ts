import assert from "node:assert/strict";
import { test } from "node:test";
import { matchTimeline } from "../src/core/match.ts";
import { STRIDE, type Track } from "../src/core/types.ts";

// Opposite columns cancel within every index tile. Only the 16 x 9
// comparison can distinguish these smoothly moving stripe patterns.
function stripes(id: string, contrast: number): Track {
  const frameCount = 96;
  const pixels = new Uint8Array(frameCount * STRIDE);
  for (let t = 0; t < frameCount; t++) {
    for (let cell = 0; cell < STRIDE / 3; cell++) {
      const tile = Math.floor(cell / 48) * 4 + Math.floor(cell % 16 / 4);
      const base = Math.round(128 + 26 * Math.sin(.22 * t + tile) + 32 * Math.cos(.11 * t + .4 * tile));
      const i = t * STRIDE + cell * 3;
      pixels.fill(base + (cell % 2 ? contrast : -contrast), i, i + 3);
    }
  }
  return { id, name: id, width: 1280, height: 720, fps: 24, frameCount, pixels };
}

const reference = stripes("ref", 28);
const exact = stripes("exact", 28);
const near = stripes("near", 30);
const others = Array.from({ length: 126 }, (_, i) => stripes("other-" + i, -15 - i % 30));

test("fine detail identifies the correct take beyond eight tied neighbours in any order", () => {
  for (const n of [9, 24]) {
    const rest = [near, ...others.slice(0, n - 2)];
    for (const pos of [0, 3, n - 1]) {
      const sources = [...rest.slice(0, pos), exact, ...rest.slice(pos)];
      const result = matchTimeline(reference, sources);
      assert.equal(result.length, 1);
      assert.equal(result[0].end, reference.frameCount);
      assert.deepEqual(result[0].match, { sourceId: "exact", sourceStart: 0, score: 1 });
    }
  }
});

test("a ninth source can be a hidden duplicate, including when all nine are equal", () => {
  const copies = Array.from({ length: 9 }, (_, i) => stripes("copy-" + i, 28));
  for (const sources of [[exact, ...others.slice(0, 7), copies[0]], copies]) {
    const result = matchTimeline(reference, sources);
    assert.equal(result.length, 1);
    assert.equal(result[0].status, "ambiguous");
    assert.equal(result[0].match, null);
    assert.equal(result[0].alternatives.length, sources === copies ? 4 : 2);
  }
});

test("a truncated tie alone cannot confirm even a perfect visible take", () => {
  for (const n of [25, 128]) {
    const hidden = others.slice(0, n - 2);
    for (const sources of [[near, ...hidden, exact], [exact, ...hidden, near]]) {
      const result = matchTimeline(reference, sources);
      assert.equal(result.length, 1);
      assert.equal(result[0].status, "ambiguous");
      assert.equal(result[0].match, null);
    }
  }
});

test("a static upper image does not veto movement visible in the full image", () => {
  const take = stripes("ticker", 28);
  for (let i = 0; i < take.pixels.length; i += STRIDE) take.pixels.fill(128, i, i + STRIDE * 2 / 3);
  const result = matchTimeline({ ...take, id: "ref" }, [take]);
  assert.equal(result.length, 1);
  assert.deepEqual(result[0].match, { sourceId: take.id, sourceStart: 0, score: 1 });
});
