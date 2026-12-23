import assert from "node:assert/strict";
import test from "node:test";
import { carryAdjustments } from "../src/core/carry.ts";
import { joinShots } from "../src/core/join.ts";
import { assign, MAX_ALTERNATIVES, splitAt } from "../src/core/review.ts";
import { restoreSession, saveSession } from "../src/core/session.ts";
import type { Edit, Segment } from "../src/core/types.ts";

const take = (sourceStart: number, score = .75) => ({ sourceId: "a", sourceStart, score });

function review() {
  const reference = { id: "r", name: "r.mp4", fps: 24, frameCount: 20, width: 640, height: 360 };
  const parts: Segment[] = [
    { start: 4, end: 6, status: "ambiguous", match: null,
      alternatives: [take(9), take(3), take(5, .25), take(17)] },
    { start: 6, end: 10, status: "ambiguous", match: null,
      alternatives: [take(5), take(11), take(7, .5), take(20)] },
    { start: 10, end: 16, status: "ambiguous", match: null,
      alternatives: [take(23), take(11, 1), take(9), take(15)] },
  ];
  const edit: Edit = {
    reference,
    sources: ["a", "b"].map(id => ({ ...reference, id, name: id + ".mp4", frameCount: 40 })),
    segments: [
      { start: 0, end: 4, status: "matched", match: take(20), alternatives: [] },
      ...parts,
      { start: 16, end: 20, status: "matched", match: take(30), alternatives: [] },
    ],
  };
  return { edit, parts, match: take(0, .98) };
}

test("join accepts an unlisted absolute in-point and retains only continuous alternatives", () => {
  const { edit, parts, match } = review();
  const snapshot = structuredClone({ edit, parts, match });
  const next = joinShots(edit, { parts, match });
  assert.deepEqual({ edit, parts, match }, snapshot);
  assert.equal(next.reference, edit.reference);
  assert.equal(next.sources, edit.sources);
  assert.equal(next.segments.length, 3);
  assert.equal(next.segments[0], edit.segments[0]);
  assert.equal(next.segments[2], edit.segments[4]);
  assert.deepEqual(next.segments[1], {
    start: 4, end: 16, status: "matched", match,
    alternatives: [take(3), take(9), take(5, (2 * .25 + 4 * .5 + 6) / 12)],
  });
  assert.throws(() => joinShots(next, { parts, match }));
});

test("a listed winner keeps its measured score and alternatives are unique and bounded", () => {
  const { edit, parts } = review();
  for (const part of parts) {
    part.alternatives = Array.from({ length: MAX_ALTERNATIVES + 2 }, (_, i) => take(i + part.start));
    part.alternatives.push(take(part.start));
  }
  const match = take(5, 1);
  const joined = joinShots(edit, { parts, match }).segments[1];
  assert.deepEqual(joined.match, match);
  assert.deepEqual(joined.alternatives, Array.from({ length: MAX_ALTERNATIVES }, (_, i) => take(i ? i + 5 : 4)));
});

test("only consecutive original objects qualify, even after a split or assignment", () => {
  const { edit, parts, match } = review();
  const [a, b, c] = parts;
  for (const invalid of [[], [a], [a, c], [b, a], [b, b], [{ ...a }, b], [a, { ...b }]]) {
    assert.throws(() => joinShots(edit, { parts: invalid, match }));
  }
  assert.throws(() => joinShots(splitAt(edit, 2, 8), { parts, match }));
  assert.throws(() => joinShots(assign(edit, 2, take(7)), { parts, match }));
  const moved = splitAt(edit, 0, 2);
  assert.equal(joinShots(moved, { parts: [a, b], match }).segments[2].end, b.end);
});

test("join refuses decided shots, missing evidence, manual placements and mixed sources", () => {
  const { edit, parts, match } = review();
  const shot = parts[1];
  for (const status of ["matched", "kept", "missing"] as const) {
    shot.status = status;
    shot.match = status === "matched" ? take(7) : null;
    assert.throws(() => joinShots(edit, { parts, match }));
  }
  shot.status = "ambiguous";
  for (const choices of [[], [take(7), { ...take(22), manual: true }], [take(7), { ...take(22), sourceId: "b" }]]) {
    shot.alternatives = choices;
    assert.throws(() => joinShots(edit, { parts, match }));
  }
});

test("join requires positive measured similarity and enough footage for the entire union", () => {
  const { edit, parts, match } = review();
  for (const invalid of [
    ...[0, -1, NaN, Infinity, 1.01].map(score => take(0, score)),
    take(-1), take(.5), take(29), { ...match, manual: true }, { ...match, sourceId: "b" },
  ]) assert.throws(() => joinShots(edit, { parts, match: invalid }));
  assert.deepEqual(joinShots(edit, { parts, match: take(28) }).segments[1].match, take(28));
  parts[1].start++;
  assert.throws(() => joinShots(edit, { parts, match }));
});

test("neighbor trims survive a join, undo and a session round trip", async () => {
  const { edit, parts, match } = review();
  const joined = joinShots(edit, { parts, match });
  const zero = { before: 0, after: 0 };
  const changes = [{ before: 2, after: 0 }, zero, zero, zero, { before: 0, after: -1 }];
  const trims = carryAdjustments(edit, changes, joined);
  assert.equal(trims.dropped, 0);
  assert.deepEqual(carryAdjustments(joined, trims.changes, edit), { changes, dropped: 0 });
  const files = [edit.reference, ...edit.sources].map(c => new File([c.id], c.name));
  const saved = await saveSession(joined, files, 9, trims.changes);
  const reopened = await restoreSession(saved, files);
  assert.deepEqual(reopened.edit, joined);
  assert.deepEqual(reopened.trims, trims.changes);
  assert.equal(reopened.frame, 9);
});
