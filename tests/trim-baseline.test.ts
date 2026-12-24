import assert from "node:assert/strict";
import test from "node:test";
import { adjustmentsChanged, carryAdjustments } from "../src/core/carry.ts";
import { applyMotion } from "../src/core/motion-review.ts";
import { assign, splitAt } from "../src/core/review.ts";
import type { Edit } from "../src/core/types.ts";

const zero = { before: 0, after: 0 };
const trim = { before: -1, after: 0 };

function example() {
  const reference = { id: "r", name: "r.mp4", fps: 24, frameCount: 80, width: 360, height: 640 };
  const edit: Edit = {
    portrait: true, reference,
    sources: ["a", "b"].map(id => ({
      ...reference, id, name: id + ".mp4", width: 1280, height: 720, frameCount: 100,
    })),
    segments: [
      ...[0, 8, 16].map(start => ({
        start, end: start + 8, status: "missing" as const, match: null, alternatives: [],
      })),
      ...[24, 52].map(start => ({
        start, end: start + 28, status: "matched" as const, alternatives: [],
        match: { sourceId: "a", sourceStart: start, score: .98 },
      })),
    ],
  };
  const picks = Array.from({length: 80}, (_, i) => i < 24 ? {sourceId: "a", sourceStart: i, x: i} : null);
  const joined = applyMotion(edit, picks, new Set([0]));
  return { saved: {edit, trims: [zero, zero, zero, zero, trim]}, joined };
}

test("undoing a tracked join still reports a reset on the saved review's last shot", () => {
  const { saved, joined } = example();
  const reset = { edit: joined, trims: [zero, zero, zero] };
  assert.equal(adjustmentsChanged(saved, reset), true);
  assert.equal(adjustmentsChanged(reset, saved), true);
  assert.equal(adjustmentsChanged(saved, {edit: joined}), true);
  assert.equal(adjustmentsChanged({edit: saved.edit}, reset), false);
});

test("renumbering a trimmed shot during a join or split leaves its saved trims clean", () => {
  const { saved, joined } = example();
  const { changes } = carryAdjustments(saved.edit, saved.trims, joined);
  assert.deepEqual(changes, [zero, zero, trim]);
  const current = { edit: joined, trims: changes };
  assert.equal(adjustmentsChanged(saved, current), false);
  assert.equal(adjustmentsChanged(current, saved), false);
  assert.equal(adjustmentsChanged(saved, {edit: joined, trims: [zero, zero, {...trim, after: 1}]}), true);
});

test("identical trim values must refer to the same interval, take and in point", () => {
  const { joined } = example();
  const saved = { edit: joined, trims: [zero, trim, zero] };
  const match = joined.segments[1].match!;
  for (const edit of [
    splitAt(joined, 0, 12),
    splitAt(joined, 1, 40),
    assign(joined, 1, {...match, sourceId: "b"}),
    assign(joined, 1, {...match, sourceStart: 25}),
  ]) {
    const trims = edit.segments.map((_, i) => i === 1 ? trim : zero);
    assert.equal(adjustmentsChanged(saved, {edit, trims}), true);
  }
});
