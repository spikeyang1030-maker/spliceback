import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { assign, needsReview, reviewCounts } from "../src/core/review.ts";
import { inspectSession, MAX_SESSION_BYTES, restoreSession, saveSession } from "../src/core/session.ts";
import type { Edit } from "../src/core/types.ts";

function fixture() {
  const reference = { id: "reference", name: "final.mp4", width: 1920, height: 1080, frameCount: 72, fps: 30000 / 1001 };
  const a = { ...reference, id: "s1", name: "原素材 #1.mov", frameCount: 180 };
  const b = { ...reference, id: "s2", name: "café.webm", frameCount: 240 };
  const take = { sourceId: a.id, sourceStart: 25, score: 0.939 };
  const other = { sourceId: b.id, sourceStart: 120, score: 0.938, manual: false };
  const edit: Edit = {
    reference, sources: [a, b],
    segments: [
      { start: 0, end: 30, status: "matched", match: take, alternatives: [other] },
      { start: 30, end: 49, status: "ambiguous", match: null, alternatives: [other, take] },
      { start: 49, end: 50, status: "missing", match: null, alternatives: [] },
      { start: 50, end: 72, status: "matched", match: { ...take, manual: true, sourceStart: 158, score: 0 }, alternatives: [] },
    ],
  };
  const files = [reference, a, b].map(c => new File(["private footage " + c.id], c.name));
  return { edit, files };
}

test("distinguish the review size limits from a malformed import", async () => {
  const { edit, files } = fixture();
  edit.reference.frameCount = 10001;
  edit.segments = Array.from({length:10001}, (_,start) => ({
    start, end:start + 1, status:"missing", match:null, alternatives:[],
  }));
  await assert.rejects(saveSession(edit, files, 0), /^Error: SESSION_LIMIT$/);
  edit.segments.pop();
  edit.reference.frameCount--;
  const saved = await saveSession(edit, files, 0);
  assert.equal((await restoreSession(saved, files)).edit.segments.length, 10000);
  for (const shot of edit.segments) {
    shot.alternatives = Array.from({length:8}, (_,sourceStart) => ({
      sourceId:"s1", sourceStart, score:0.5,
    }));
  }
  await assert.rejects(saveSession(edit, files, 0), /^Error: SESSION_LIMIT$/);
});

test("session saves only the portable edit, playhead, sizes and fingerprints", async () => {
  const { edit, files } = fixture();
  const contents = await saveSession(edit, [...files].reverse(), 71);
  const project = JSON.parse(contents);
  assert.deepEqual(Object.keys(project).sort(), ["edit", "fingerprints", "format", "frame", "version"]);
  assert.equal(project.format, "SpliceBack");
  assert.equal(project.version, 1);
  assert.equal(contents.includes("private footage"), false);
  assert.deepEqual(inspectSession(contents), files.map(({ name, size }) => ({ name, size })));
  const restored = await restoreSession(contents, [files[2], files[0], files[1]]);
  assert.deepEqual(restored.edit, edit);
  assert.equal(restored.frame, 71);
  restored.files.forEach((file, i) => assert.equal(file, files[i]));
  assert.equal(await saveSession(restored.edit, restored.files, restored.frame), contents);
});

test("legacy fallback shots stay pending until explicitly kept, including on reopen", async () => {
  const { edit, files } = fixture();
  const legacy = await restoreSession(await saveSession(edit,files,33),files);
  assert.deepEqual(legacy.edit.segments.filter(needsReview),edit.segments.slice(1,3));
  const partial = assign(legacy.edit,1,null);
  assert.deepEqual(reviewCounts(partial.segments),{pending:1,kept:1,linked:2});
  const kept = assign(partial,2,null);
  const text = await saveSession(kept,files,33);
  const reopened = await restoreSession(text,files);
  assert.deepEqual(reopened.edit.segments.filter(needsReview),[]);
  assert.deepEqual(reopened.edit.segments.slice(1,3),edit.segments.slice(1,3).map(s=>({...s,status:"kept"})));
  const invalid = JSON.parse(text);
  invalid.edit.segments[0].status = "kept";
  assert.throws(()=>inspectSession(JSON.stringify(invalid)),/SESSION/);
});

test("relink renamed or swapped files by content and carry current names into future exports", async () => {
  const { edit, files } = fixture();
  const contents = await saveSession(edit, files, 0);
  const moved = [
    new File([files[0]], "renamed.mp4"),
    new File([files[1]], files[2].name),
    new File([files[2]], files[1].name),
  ];
  const restored = await restoreSession(contents, [...moved].reverse());
  assert.deepEqual([restored.edit.reference, ...restored.edit.sources].map(c => c.name), moved.map(f => f.name));
  assert.deepEqual(restored.edit.segments, edit.segments);
  restored.files.forEach((file, i) => assert.equal(file, moved[i]));
});

test("reserve same-name copies globally before resolving renamed copies", async () => {
  const { edit, files } = fixture();
  files[2] = new File([files[1]], files[2].name);
  const contents = await saveSession(edit, files, 31);
  const one = new File([files[1]], "one.mov");
  const two = new File([files[1]], "two.mov");
  const restored = await restoreSession(contents, [files[2], one, files[0]]);
  assert.equal(restored.files[1], one);
  assert.equal(restored.files[2], files[2]);
  await assert.rejects(restoreSession(contents, [files[0], one, two]), /SESSION_AMBIGUOUS/);
});

test("sample the head, center and tail of large files and verify the original byte length", async () => {
  const { edit, files } = fixture();
  const block = 64 * 1024;
  const bytes = new Uint8Array(7 * block + 1);
  for (let i = 0; i < bytes.length; i++) bytes[i] = i % 251;
  const name = files[2].name;
  files[2] = new File([bytes], name);
  const contents = await saveSession(edit, files, 0);
  const hash = createHash("sha256").update(bytes.slice(0, block))
    .update(bytes.slice(3 * block, 4 * block)).update(bytes.slice(-block)).digest("hex");
  assert.deepEqual(JSON.parse(contents).fingerprints[2], { size: bytes.length, sha256: hash });
  for (const index of [0, Math.floor(bytes.length / 2), bytes.length - 1]) {
    const changed = bytes.slice();
    changed[index] ^= 1;
    await assert.rejects(restoreSession(contents, [files[0], files[1], new File([changed], name)]), /SESSION_FILES/);
  }
  const project = JSON.parse(contents);
  project.fingerprints[2].size++;
  await assert.rejects(restoreSession(JSON.stringify(project), files), /SESSION_FILES/);
});

test("reject missing files, duplicate names and file read failures", async () => {
  const { edit, files } = fixture();
  const contents = await saveSession(edit, files, 0);
  await assert.rejects(restoreSession(contents, files.slice(1)), /SESSION_FILES/);
  await assert.rejects(saveSession(edit, files.slice(1), 0), /SESSION_FILES/);
  await assert.rejects(restoreSession(contents, [files[0], files[2], new File(["x"], "CAFE\u0301.WEBM")]), /DUPLICATE/);
  const unreadable = new File(["broken"], files[0].name);
  unreadable.arrayBuffer = () => Promise.reject(new Error("missing local file"));
  await assert.rejects(saveSession(edit, [unreadable, ...files.slice(1)], 0), /SESSION_FILES/);
});

test("inspect and restore reject invalid structure and out-of-range suggestions before reading media", async () => {
  const { edit, files } = fixture();
  const contents = await saveSession(edit, files, 0);
  const p = JSON.parse(contents);
  const ref = p.edit.reference;
  const shots = p.edit.segments;
  const suggestion = shots[1].alternatives[0];
  for (const invalid of [
    "broken", "null", "[]", '{"__proto__":{},' + contents.slice(1),
    JSON.stringify({ ...p, author: "extra" }), JSON.stringify({ ...p, version: 2 }),
    JSON.stringify({ ...p, fingerprints: [] }), JSON.stringify({ ...p, frame: ref.frameCount }),
    JSON.stringify({ ...p, fingerprints: [{ size: 1, sha256: "bad" }, ...p.fingerprints.slice(1)] }),
    JSON.stringify({ ...p, edit: { ...p.edit, segments: Array(10001).fill(null) } }),
    ...["../a", "C:\\Media\\a.mov", "file:///tmp/a", "a\0b", ".", "", "\ud800", "FINAL.MP4"].map(name =>
      JSON.stringify({ ...p, edit: { ...p.edit, sources: [{ ...p.edit.sources[0], name }, p.edit.sources[1]] } })),
    ...[{ width: 0 }, { fps: 29.123 }, { frameCount: 120000 }, { pixels: [] }, { id: "s1" }].map(update =>
      JSON.stringify({ ...p, edit: { ...p.edit, reference: { ...ref, ...update } } })),
    ...[{ sourceStart: -1 }, { sourceStart: 222 }, { sourceId: "other" }, { manual: 1 }, { score: "0.1" },
      { score: 2 }, { score: null }, { extra: 0 }].map(update => {
      const value = JSON.parse(contents);
      value.edit.segments[1].alternatives = [{ ...suggestion, ...update }];
      return JSON.stringify(value);
    }),
  ]) {
    assert.throws(() => inspectSession(invalid), /^Error: SESSION$/);
    await assert.rejects(restoreSession(invalid, []), /^Error: SESSION$/);
  }
  await assert.rejects(saveSession(edit, files, -1), /^Error: SESSION$/);
  edit.segments[0].start = 1;
  await assert.rejects(saveSession(edit, files, 0), /^Error: SESSION$/);
});

test("enforce the UTF-8 byte cap even on otherwise valid JSON", async () => {
  const { edit, files } = fixture();
  const contents = await saveSession(edit, files, 0);
  assert.ok(inspectSession(contents.padEnd(MAX_SESSION_BYTES - 32)).length);
  assert.throws(() => inspectSession(contents.padEnd(MAX_SESSION_BYTES)), /^Error: SESSION$/);
});

test("bound nested structures without counting brackets in quoted filenames", async () => {
  const { edit, files } = fixture();
  edit.sources[0].name = '[[[["{{{{{{.mp4';
  files[1] = new File([files[1]], edit.sources[0].name);
  const contents = await saveSession(edit, files, 0);
  assert.equal(inspectSession(contents)[1].name, files[1].name);
  assert.throws(() => inspectSession("[".repeat(100000) + "]".repeat(100000)), /^Error: SESSION$/);
  assert.throws(() => inspectSession("[" + "{},".repeat(150000) + "{}]"), /^Error: SESSION$/);
});
