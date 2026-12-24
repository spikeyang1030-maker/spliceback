import assert from "node:assert/strict";
import test from "node:test";
import { applyAdditions, proposeAdditions } from "../src/core/add-takes.ts";
import { toCsv, toMlt, toOtio, toXmeml } from "../src/core/export.ts";
import { assign, sliceCandidate, splitAt } from "../src/core/review.ts";
import { inspectSession, restoreSession, saveSession } from "../src/core/session.ts";
import { validateEdit } from "../src/core/timing.ts";
import type { Candidate, Edit } from "../src/core/types.ts";

function fixture() {
  const reference = { id: "r", name: "cut.mp4", width: 360, height: 640, frameCount: 6, fps: 24 };
  const a = { ...reference, id: "a", name: "a.mp4", width: 1280, height: 720, frameCount: 20 };
  const b = { ...a, id: "b", name: "b.mp4", width: 640, height: 360 };
  const match: Candidate = { sourceId: "a", sourceStart: 4, manual: true, score: 0, cropPath: [0, 1, 5, 21, 85, 876] };
  const other: Candidate = { ...match, sourceId: "b", sourceStart: 9, cropPath: [438, 220, 222, 6, 1, 0] };
  const edit: Edit = {
    portrait: true, reference, sources: [a, b],
    segments: [{ start: 0, end: 6, match, alternatives: [other], status: "matched" }],
  };
  return { edit, match, other, files: [reference, a, b].map(c => new File([c.id], c.name)) };
}

test("only projects with moving crops use v4, including kept shots and optional trims", async () => {
  const { edit, files } = fixture();
  const trims = [{ before: -1, after: 2 }];
  const saved = await saveSession(edit, files, 5, trims);
  assert.equal(JSON.parse(saved).version, 4);
  assert.deepEqual(await restoreSession(saved, files), { edit, files, frame: 5, trims });
  const kept = assign(edit, 0, null);
  const text = await saveSession(kept, files, 1);
  assert.equal(JSON.parse(text).version, 4);
  assert.deepEqual((await restoreSession(text, files)).edit, kept);
  assert.throws(() => inspectSession(JSON.stringify({ ...JSON.parse(text), version: 3 })), /SESSION/);
  kept.segments[0].alternatives = [{ sourceId: "a", sourceStart: 1, score: .9, cropX: 0 }];
  const fixed = JSON.parse(await saveSession(kept, files, 1));
  assert.equal(fixed.version, 3);
  assert.throws(() => inspectSession(JSON.stringify({ ...fixed, version: 4 })), /SESSION/);
});

test("validate each path against its own source, duration and manual placement on save and import", async () => {
  const { edit, files, match, other } = fixture();
  const project = JSON.parse(await saveSession(edit, files, 0));
  async function invalid() {
    assert.throws(() => validateEdit(edit), /DATA/);
    await assert.rejects(saveSession(edit, files, 0), /^Error: SESSION$/);
    assert.throws(() => inspectSession(JSON.stringify({ ...project, edit })), /^Error: SESSION$/);
  }
  for (const candidate of [match, other]) {
    const path = candidate.cropPath!;
    for (const bad of [null, {}, "123456", [], path.slice(1), [...path, 0], Array(6),
      ...[-1, Math.max(...path) + 1, .5, NaN, Infinity, "1", null, [1]].map(x => [0, 0, x, 0, 0, 0])]) {
      candidate.cropPath = bad as number[];
      await invalid();
    }
    candidate.cropPath = path;
    candidate.cropX = 0;
    await invalid();
    delete candidate.cropX;
    candidate.manual = false;
    await invalid();
    candidate.manual = true;
    candidate.score = .5;
    await invalid();
    candidate.score = 0;
  }
  delete edit.portrait;
  await invalid();
  assert.throws(() => inspectSession(JSON.stringify({ ...project, version: 1, edit })), /SESSION/);
});

test("splits slice both sides of every path relative to the current shot and leave undo state intact", () => {
  const { edit, match, other } = fixture();
  const before = structuredClone(edit);
  const next = splitAt(splitAt(edit, 0, 1), 1, 4);
  assert.deepEqual(next.segments.map(s => [s.match!.sourceStart, s.match!.cropPath]),
    [[4, [0]], [5, [1, 5, 21]], [8, [85, 876]]]);
  assert.deepEqual(next.segments.map(s => [s.alternatives[0].sourceStart, s.alternatives[0].cropPath]),
    [[9, [438]], [10, [220, 222, 6]], [13, [1, 0]]]);
  const kept = splitAt(assign(edit, 0, null), 0, 1);
  const relinked = assign(kept, 0, kept.segments[0].alternatives[0]);
  assert.deepEqual(relinked.segments[0], next.segments[0]);
  assert.deepEqual(edit, before);
  assert.notEqual(sliceCandidate(other, 0, 6).cropPath, other.cropPath);
  for (const [offset, length] of [[-1, 2], [1, 6], [.5, 1], [0, 0], [1, 1.5]]) {
    assert.throws(() => sliceCandidate(match, offset, length), RangeError);
  }
});

test("a partial rescan cuts alternatives without discarding a moving crop at the same in point", () => {
  const { edit, match, other } = fixture();
  const current: Edit = { ...edit, segments: [
    { start: 0, end: 6, status: "ambiguous", match: null, alternatives: [match, other] },
  ] };
  const fixed = { sourceId: "a", sourceStart: 6, score: .96, cropX: 12 };
  const fresh: Edit = { ...edit, segments: [
    { start: 0, end: 2, status: "missing", match: null, alternatives: [] },
    { start: 2, end: 5, status: "matched", match: fixed, alternatives: [] },
    { start: 5, end: 6, status: "missing", match: null, alternatives: [] },
  ] };
  assert.deepEqual(proposeAdditions(current, edit, true), []);
  const result = applyAdditions(current, fresh, new Set([0]), true);
  const middle = result.segments[1];
  assert.deepEqual(middle.match, fixed);
  assert.deepEqual(result.segments.map(s => s.alternatives.map(c => [c.sourceStart, c.cropPath])), [
    [[4, [0, 1]], [9, [438, 220]]],
    [[6, [5, 21, 85]], [11, [222, 6, 1]]],
    [[9, [876]], [14, [0]]],
  ]);
  const moving = assign(result, 1, middle.alternatives[0]);
  assert.deepEqual(assign(moving, 1, fixed), result);
});

test("moving crop hints have no effect on exported media, framing or source timing", () => {
  const { edit, match, other } = fixture();
  const exportAll = () => [toMlt(edit, "", false, true), toXmeml(edit, "", true), toOtio(edit), toCsv(edit)];
  const moving = exportAll();
  delete match.cropPath;
  delete other.cropPath;
  assert.deepEqual(moving, exportAll());
});
