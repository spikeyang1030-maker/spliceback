import assert from "node:assert/strict";
import test from "node:test";
import type { Adjustment } from "../src/core/recut.ts";
import { inspectSession, restoreSession, saveSession } from "../src/core/session.ts";
import type { Edit } from "../src/core/types.ts";

function fixture() {
  const reference = { id: "r", name: "edit.mp4", fps: 24, frameCount: 8, width: 640, height: 360 };
  const source = { ...reference, id: "s", name: "take.mp4", frameCount: 20 };
  const match = { sourceId: source.id, sourceStart: 5, score: .97 };
  const edit: Edit = {
    reference, sources: [source],
    segments: [
      { start: 0, end: 5, status: "matched", match, alternatives: [] },
      { start: 5, end: 8, status: "ambiguous", match: null, alternatives: [match] },
    ],
  };
  const files = [reference, source].map(c => new File([c.id], c.name));
  return { edit, files };
}

const zero = { before: 0, after: 0 };
const invalid = /^Error: SESSION$/;

test("omitting trims and explicitly clearing them produce identical v1 sessions", async () => {
  const { edit, files } = fixture();
  const legacy = await saveSession(edit, files, 7);
  assert.equal(await saveSession(edit, files, 7, [zero, zero]), legacy);
  assert.equal(JSON.parse(legacy).version, 1);
  assert.ok(!Object.hasOwn(JSON.parse(legacy), "trims"));
  assert.deepEqual(await restoreSession(legacy, files), { edit, files, frame: 7 });
});

test("partial reviews retain signed trims and original playhead across renamed media and resave", async () => {
  const { edit, files } = fixture();
  const trims = [{ before: -14, after: 10 }, zero]; // Move [5, 10) to the final frame [19, 20).
  const text = await saveSession(edit, files, 7, trims);
  const legacy = JSON.parse(await saveSession(edit, files, 7));
  assert.deepEqual(JSON.parse(text), { ...legacy, version: 2, trims });
  assert.deepEqual(inspectSession(text), files.map(({ name, size }) => ({ name, size })));
  const moved = new File([files[1]], "new name.mp4");
  const restored = await restoreSession(text, [moved, files[0]]);
  assert.deepEqual(restored.trims, trims);
  assert.deepEqual(restored.edit.segments, edit.segments);
  assert.deepEqual(restored.edit.reference, edit.reference);
  assert.equal(restored.edit.sources[0].name, moved.name);
  assert.equal(restored.frame, 7);
  const saved = await saveSession(restored.edit, restored.files, restored.frame, restored.trims);
  assert.deepEqual(await restoreSession(saved, restored.files), restored);
});

test("a trim can move both endpoints to the first frame or extend to the full source", async () => {
  const { edit, files } = fixture();
  for (const after of [-9, 10]) {
    const trims = [{ before: 5, after }, zero];
    const saved = await saveSession(edit, files, 0, trims);
    assert.deepEqual((await restoreSession(saved, files)).trims, trims);
  }
});

test("save, inspect and restore reject malformed trims and invalid source ranges", async () => {
  const { edit, files } = fixture();
  const base = JSON.parse(await saveSession(edit, files, 0));
  for (const trims of [
    null, {}, [], [zero], [zero, zero, zero], new Array(2), [null, zero], [[], zero],
    [{ before: 0 }, zero], [{ ...zero, extra: 1 }, zero], [{ ...zero, before: "0" }, zero],
    [{ ...zero, after: .5 }, zero], [{ ...zero, before: Number.MAX_SAFE_INTEGER + 1 }, zero],
    [{ ...zero, after: Infinity }, zero], [{ before: 6, after: -1 }, zero],
    [{ before: -1, after: 11 }, zero], [{ before: -2, after: -3 }, zero],
    [{ before: -15, after: 10 }, zero], [{ before: 5, after: -11 }, zero],
  ]) {
    await assert.rejects(saveSession(edit, files, 0, trims as Adjustment[]), invalid);
    const text = JSON.stringify({ ...base, version: 2, trims });
    assert.throws(() => inspectSession(text), invalid);
    await assert.rejects(restoreSession(text, []), invalid);
  }
  for (const version of [1, 3]) {
    assert.throws(() => inspectSession(JSON.stringify({ ...base, version, trims: [zero, zero] })), invalid);
  }
  assert.throws(() => inspectSession(JSON.stringify({ ...base, version: 2 })), invalid);
});

test("unmatched shots cannot carry adjustments even with alternatives or no duration change", async () => {
  const { edit, files } = fixture();
  const trims = [zero, { before: 1, after: -1 }];
  for (const status of ["ambiguous", "missing", "kept"] as const) {
    edit.segments[1].status = status;
    await assert.rejects(saveSession(edit, files, 0, trims), invalid);
    const base = JSON.parse(await saveSession(edit, files, 0));
    assert.throws(() => inspectSession(JSON.stringify({ ...base, version: 2, trims })), invalid);
  }
});
