import assert from "node:assert/strict";
import { test } from "node:test";
import { createView } from "../src/core/crop-search.ts";
import { DETAIL_STRIDE as cells } from "../src/core/detail.ts";
import { sourcePlacements } from "../src/core/portrait.ts";
import { STRIDE, type Segment } from "../src/core/types.ts";

const start = 3, length = 40, end = start + length, pos = 9;
const take = { id: "take/0", name: "wide.mp4", width: 1280, height: 720, frameCount: 112, fps: 24 };
const native = { sourceId: take.id, sourceStart: pos, score: .98, cropX: 314 };

function fixture() {
  const view = createView(take, 314);
  const neighbor = createView(take, 317);
  const ref = {
    ...take, id: "ref", width: 360, height: 640, frameCount: end,
    pixels: new Uint8Array(end * STRIDE), detail: new Uint8Array(end * cells).fill(0x77),
  };
  // Each frame changes a different cell, so distinct times are orthogonal.
  // The first delta depends on the previous shot and should be ignored.
  view.detail.fill(0x77);
  for (let t = 0; t < take.frameCount; t++) view.detail[t * cells + t] = 0x7e;
  ref.detail.set(view.detail.subarray((pos + 1) * cells, (pos + length) * cells), (start + 1) * cells);
  const match = { sourceId: view.id, sourceStart: pos, score: .98 };
  const shot: Segment = { start, end, status: "matched", match, alternatives: [] };
  const check = (changes: Partial<Segment> = {}) =>
    sourcePlacements(ref, [view, neighbor], [{ ...shot, ...changes }])[0];
  return { view, neighbor, ref, match, shot, check };
}

test("unique motion restores the real ID and keeps one crop per file and in-point", () => {
  const { neighbor, match, check } = fixture();
  const duplicate = { ...match, sourceId: neighbor.id };
  const next = { ...duplicate, sourceStart: pos + 1, score: .95 };
  const hint = { ...next, sourceId: take.id, cropX: 317 };
  const alternatives = [duplicate, next, { ...next, sourceId: match.sourceId }];
  assert.deepEqual(check({ alternatives }), {
    start, end, status: "matched", match: native, alternatives: [hint],
  });
  assert.deepEqual(check({ status: "ambiguous", match: null, alternatives: [match, ...alternatives] }), {
    start, end, status: "ambiguous", match: null, alternatives: [native, hint],
  });
});

test("manual hints keep their crop, distinct files and gaps survive conversion", () => {
  const { view, neighbor, ref, shot, match } = fixture();
  const other = createView({ ...take, id: "other" }, 0);
  const manual = { sourceId: neighbor.id, sourceStart: pos, score: 0, manual: true };
  const gap: Segment = { start: 0, end: start, status: "missing", match: null, alternatives: [] };
  const pending: Segment = { ...shot, status: "ambiguous", match: null,
    alternatives: [manual, match, { ...match, sourceId: other.id }] };
  assert.deepEqual(sourcePlacements(ref, [other, view, neighbor], [gap, pending]), [gap, {
    ...pending, alternatives: [
      { ...manual, sourceId: take.id, cropX: 317 },
      { ...native, sourceId: "other", cropX: 0 },
    ],
  }]);
});

test("short, weak or contradictory evidence leaves the proposed placement for review", () => {
  const { check, match, ref } = fixture();
  assert.equal(check({ end: start + 16 }).status, "matched");
  assert.equal(check({ end: start + 15 }).status, "ambiguous");
  assert.equal(check({ match: { ...match, score: .89 } }).status, "ambiguous");
  assert.equal(check({ match: { ...match, sourceStart: pos + 1 } }).status, "ambiguous");
  assert.equal(check({ alternatives: [{ ...match, sourceStart: pos + 1, score: .99 }] }).status, "ambiguous");
  ref.detail.fill(0x77);
  assert.deepEqual(check(), { start, end, status: "ambiguous", match: null, alternatives: [native] });
});

test("a second exact occurrence or a conflicting ten-frame tail vetoes a strong overall fit", () => {
  const { view, check } = fixture();
  view.detail.copyWithin((pos + 48) * cells, pos * cells, (pos + length) * cells);
  assert.equal(check().status, "ambiguous");

  const local = fixture();
  const tail = pos + length - 10;
  local.ref.detail.set(local.view.detail.subarray((tail + 2) * cells, (tail + 12) * cells), (end - 10) * cells);
  assert.equal(local.check().status, "ambiguous");
});

test("a horizontal pan with partial detail agreement needs consistent RGB changes", () => {
  const { view, ref, check, match } = fixture();
  const candidate = { ...match, score: 1 - 1/32 };
  for (let i = 0; i < length; i++) {
    // Same moving cell, with one extra independent gradient component.
    view.detail[(pos + i) * cells + pos + i] = 0xee;
    for (let k = 0; k < STRIDE; k++) {
      const value = 80 + Math.floor(k / 3) % 16 + i;
      ref.pixels[(start + i) * STRIDE + k] = value;
      view.pixels[(pos + i) * STRIDE + k] = value + (i % 2 ? 1 : -1);
    }
  }
  assert.equal(check({ match: candidate }).status, "ambiguous");
  // A constant bias has the same absolute error but preserves every delta.
  view.pixels.set(ref.pixels.subarray(start * STRIDE).map(v => v + 1), pos * STRIDE);
  assert.equal(check({ match: candidate }).status, "matched");
});
