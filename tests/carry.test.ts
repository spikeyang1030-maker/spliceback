import assert from "node:assert/strict";
import test from "node:test";
import { carryAdjustments } from "../src/core/carry.ts";
import { recut } from "../src/core/recut.ts";
import { assign, splitAt } from "../src/core/review.ts";
import type { Edit } from "../src/core/types.ts";

function review(): Edit {
  const reference = { id: "r", name: "r.mp4", fps: 24, frameCount: 30, width: 640, height: 360 };
  return {
    reference,
    sources: ["a", "b"].map(id => ({ ...reference, id, name: id + ".mp4" })),
    segments: [0, 10, 20].map(start => ({
      start, end: start + 10, status: "matched", alternatives: [],
      match: { sourceId: "a", sourceStart: 5, score: .98 },
    })),
  };
}

const zero = { before: 0, after: 0 };
const slip = { before: -2, after: 2 };
const extend = { before: 3, after: 1 };

test("manual confirmation preserves both trim edges without sharing objects", () => {
  const previous = review();
  const next = assign(previous, 1, { sourceId: "a", sourceStart: 5, manual: true, score: 0 });
  const changes = structuredClone([zero, slip, extend]);
  const snapshot = structuredClone({ previous, changes, next });
  const result = carryAdjustments(previous, changes, next);
  assert.deepEqual(result, { changes, dropped: 0 });
  assert.deepEqual(recut(next, result.changes), recut(previous, changes));
  result.changes[0].before++;
  result.changes[1].after++;
  assert.deepEqual({ previous, changes, next }, snapshot);
});

test("a new source or in point drops one trim per affected shot, including a zero-net slip", () => {
  const previous = review();
  const swapped = assign(previous, 0, { sourceId: "b", sourceStart: 5, score: .98 });
  const next = assign(swapped, 1, { sourceId: "a", sourceStart: 6, score: .98 });
  assert.deepEqual(carryAdjustments(previous, [slip, extend, extend], next), {
    changes: [zero, zero, extend], dropped: 2,
  });
});

test("splitting resets both halves and keeps later trims at their reference frames", () => {
  const previous = review();
  const next = splitAt(previous, 1, 14);
  const result = carryAdjustments(previous, [extend, slip, slip], next);
  assert.deepEqual(result, { changes: [extend, zero, zero, slip], dropped: 1 });
  assert.deepEqual(carryAdjustments(next, result.changes, previous), {
    changes: [extend, zero, slip], dropped: 0,
  });
  result.changes[1].after++;
  assert.deepEqual(result.changes[2], zero);
  result.changes[2].before--;
  assert.deepEqual(carryAdjustments(next, result.changes, previous), {
    changes: [extend, zero, slip], dropped: 2,
  });
});

test("moving a cut invalidates both neighbors even when their source placements stay fixed", () => {
  const next = review();
  next.segments[0].end = next.segments[1].start = 11;
  assert.deepEqual(carryAdjustments(review(), [extend, { before: 0, after: -1 }, slip], next), {
    changes: [zero, zero, slip], dropped: 2,
  });
});
