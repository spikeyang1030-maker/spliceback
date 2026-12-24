import assert from "node:assert/strict";
import test from "node:test";
import { recut } from "../src/core/recut.ts";
import { inspectSession, restoreSession, saveSession } from "../src/core/session.ts";
import type { Edit } from "../src/core/types.ts";

function fixture() {
  const reference = { id: "r", name: "vertical.mp4", width: 360, height: 640, frameCount: 8, fps: 24 };
  const a = { ...reference, id: "a", name: "a.mp4", width: 1280, height: 720, frameCount: 20 };
  const b = { ...a, id: "b", name: "b.mp4", width: 640, height: 360 };
  const edit: Edit = {
    portrait: true, reference, sources: [a, b],
    segments: [{
      start: 0, end: 8, status: "matched",
      match: { sourceId: a.id, sourceStart: 4, score: .98, cropX: 876 },
      alternatives: [
        { sourceId: b.id, sourceStart: 1, score: .83, cropX: 438 },
        { sourceId: b.id, sourceStart: 9, score: .80, cropX: 0 },
      ],
    }],
  };
  return { edit, files: [reference, a, b].map(c => new File([c.id], c.name)) };
}

const invalid = /^Error: SESSION$/;
const trims = [{ before: 2, after: -1 }];

test("portrait sessions retain source-pixel crop hints and optional trims in v3", async () => {
  const { edit, files } = fixture();
  const text = await saveSession(edit, files, 7);
  const data = JSON.parse(text);
  assert.equal(data.version, 3);
  assert.ok(!Object.hasOwn(data, "trims"));
  assert.deepEqual(await restoreSession(text, files), { edit, files, frame: 7 });
  const trimmed = await saveSession(edit, files, 7, trims);
  assert.deepEqual(JSON.parse(trimmed), { ...data, trims });
  const restored = await restoreSession(trimmed, files);
  assert.deepEqual(restored, { edit, files, frame: 7, trims });
  const cut = recut(restored.edit, restored.trims!);
  assert.equal(cut.portrait, true);
  assert.equal(cut.reference.frameCount, 9);
  assert.equal(cut.segments[0].match!.sourceStart, 2);
  assert.throws(() => inspectSession(JSON.stringify({ ...data, trims: [{ before: 5, after: 0 }] })), invalid);
});

test("only v3 accepts portrait mode and only portrait mode accepts crop hints", async () => {
  const { edit, files } = fixture();
  const shot = edit.segments[0];
  delete shot.match!.cropX;
  shot.alternatives = [];
  const data = JSON.parse(await saveSession(edit, files, 0));
  assert.equal(data.version, 3);
  for (const portrait of [undefined, false, 1]) {
    assert.throws(() => inspectSession(JSON.stringify({ ...data, edit: { ...edit, portrait } })), invalid);
  }
  for (const version of [1, 2]) {
    const legacy = { ...data, edit: structuredClone(edit), version, trims: version === 2 ? trims : undefined };
    assert.throws(() => inspectSession(JSON.stringify(legacy)), invalid);
    delete legacy.edit.portrait;
    assert.doesNotThrow(() => inspectSession(JSON.stringify(legacy)));
    const match = legacy.edit.segments[0].match!;
    match.cropX = 0;
    assert.throws(() => inspectSession(JSON.stringify(legacy)), invalid);
    await assert.rejects(saveSession(legacy.edit, files, 0, legacy.trims), invalid);
    delete match.cropX;
    legacy.edit.segments[0].alternatives.push({ ...match, cropX: 0 });
    assert.throws(() => inspectSession(JSON.stringify(legacy)), invalid);
  }
});

test("portrait import checks exact aspect ratios and each candidate's own source bounds", async () => {
  const { edit, files } = fixture();
  const data = JSON.parse(await saveSession(edit, files, 0));
  const shot = data.edit.segments[0];
  for (const [candidate, limit] of [[shot.match, 876], [shot.alternatives[0], 438]]) {
    for (const x of [-1, .5, limit + 1, "1", null]) {
      candidate.cropX = x;
      assert.throws(() => inspectSession(JSON.stringify(data)), invalid);
    }
    candidate.cropX = limit;
  }
  for (const clip of [data.edit.reference, ...data.edit.sources]) {
    clip.width++;
    assert.throws(() => inspectSession(JSON.stringify(data)), invalid);
    clip.width--;
  }
});
