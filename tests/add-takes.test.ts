import assert from "node:assert/strict";
import test from "node:test";
import { applyAdditions, proposeAdditions } from "../src/core/add-takes.ts";
import { MAX_SHOTS, restoreSession, saveSession } from "../src/core/session.ts";
import { MAX_FRAMES, MAX_SOURCES } from "../src/core/timing.ts";
import type { Candidate, Edit, Segment } from "../src/core/types.ts";

const pending = (start: number, end: number, ...alternatives: Candidate[]): Segment =>
  ({ start, end, status: alternatives.length ? "ambiguous" : "missing", match: null, alternatives });
const linked = (start: number, end: number, match: Candidate): Segment =>
  ({ start, end, status: "matched", match, alternatives: [] });

function fixture() {
  const reference = { id: "reference", name: "cut.mp4", width: 360, height: 640, fps: 24, frameCount: 60 };
  const take = { ...reference, id: "s1", name: "old.mp4", width: 1280, height: 720, frameCount: 100 };
  const old = { sourceId: "s1", sourceStart: 5, score: .81, cropX: 5 };
  const current: Edit = {
    portrait: true, reference, sources: [take],
    segments: [
      pending(0, 6), linked(6, 9, { ...old, manual: true, score: 0 }),
      { ...pending(9, 13, old), status: "kept" }, pending(13, 35, old),
      pending(35, 50), pending(50, 60, old),
    ],
  };
  const a = { sourceId: "s1", sourceStart: 30, score: .98, cropX: 0 };
  const b = { sourceId: "s3", sourceStart: 10, score: .97, cropX: 876 };
  const fresh: Edit = {
    portrait: true, reference: { ...reference },
    sources: ["first", "unused", "last"].map((name, i) => ({ ...take, id: "s" + (i+1), name: name + ".mp4" })),
    segments: [
      linked(0, 18, b), linked(18, 23, { ...a, manual: true, score: 0 }), pending(23, 27, a),
      linked(27, 41, a), pending(41, 43), linked(43, 48, { ...b, sourceId: "s2" }),
      linked(48, 60, { ...a, sourceStart: 5 }),
    ],
  };
  return { current, fresh, old, a, b };
}

test("only automatic placements intersecting pending intervals are offered, in timeline order", () => {
  const { current, fresh, a, b } = fixture();
  assert.deepEqual(proposeAdditions(current, fresh), [
    { start: 0, end: 6, match: b },
    { start: 13, end: 18, match: { ...b, sourceStart: 23 } },
    { start: 27, end: 35, match: a },
    { start: 35, end: 41, match: { ...a, sourceStart: 38 } },
    { start: 43, end: 48, match: { ...b, sourceId: "s2" } },
    { start: 48, end: 50, match: { ...a, sourceStart: 5 } },
    { start: 50, end: 60, match: { ...a, sourceStart: 7 } },
  ]);
  assert.equal(applyAdditions(current, fresh, new Set()), current);
  for (const index of [-1, .5, 7, NaN]) {
    assert.throws(() => applyAdditions(current, fresh, new Set([1, index])), /DATA/);
  }
});

test("only selected intervals split old shots and append files in scan order, surviving save and reopen", async () => {
  const { current, fresh, old, a, b } = fixture();
  const before = structuredClone([current, fresh]);
  const edit = applyAdditions(current, fresh, new Set([6, 5, 3, 2, 1]), false, ["s3", "s4"]);
  assert.deepEqual([current, fresh], before);
  assert.deepEqual(edit.sources.map(c => c.name), ["old.mp4", "first.mp4", "last.mp4"]);
  const [, first, last] = edit.sources;
  assert.equal(new Set(edit.sources.map(c => c.id)).size, 3);
  for (const clip of [first, last]) assert.ok(!["reference", "s1", "s3", "s4"].includes(clip.id));
  assert.deepEqual(edit.segments, [
    ...current.segments.slice(0, 3),
    { ...linked(13, 18, { ...b, sourceId: last.id, sourceStart: 23 }), alternatives: [old] },
    pending(18, 27, { ...old, sourceStart: 10 }),
    { ...linked(27, 35, { ...a, sourceId: first.id }), alternatives: [{ ...old, sourceStart: 19 }] },
    linked(35, 41, { ...a, sourceId: first.id, sourceStart: 38 }),
    pending(41, 48), linked(48, 50, { ...a, sourceId: first.id, sourceStart: 5 }),
    { ...linked(50, 60, { ...a, sourceId: first.id, sourceStart: 7 }), alternatives: [old] },
  ]);
  const files = [edit.reference, ...edit.sources].map(c => new File([c.id], c.name));
  const text = await saveSession(edit, files, 25);
  assert.deepEqual((await restoreSession(text, files)).edit, edit);
});

test("an interior pick preserves both sides and the next scan can fill a different part from the same file", () => {
  const { current, fresh, a, old } = fixture();
  fresh.sources = [fresh.sources[0]];
  fresh.segments = [pending(0, 15), linked(15, 21, a), linked(21, 28, { ...a, sourceStart: 60 }), pending(28, 60)];
  const first = applyAdditions(current, fresh, new Set([0]));
  const sourceId = first.sources[1].id;
  assert.notEqual(sourceId, a.sourceId);
  assert.deepEqual(first.segments.slice(3, 6), [
    pending(13, 15, old),
    { ...linked(15, 21, { ...a, sourceId }), alternatives: [{ ...old, sourceStart: 7 }] },
    pending(21, 35, { ...old, sourceStart: 13 }),
  ]);
  const second = applyAdditions(first, fresh, new Set([0]), true);
  assert.deepEqual(second.sources, first.sources);
  assert.equal(second.segments[4], first.segments[4]);
  assert.deepEqual(second.segments[5].match, { ...a, sourceId, sourceStart: 60 });
  assert.deepEqual(second.segments[6], pending(28, 35, { ...old, sourceStart: 20 }));
  assert.deepEqual(proposeAdditions(second, fresh, true), []);
});

test("explicit rescan reuses the old file ID, even if the worker numbered it differently", () => {
  const { current, fresh, a } = fixture();
  fresh.sources = [{ ...current.sources[0], id: "other" }];
  fresh.segments = [linked(0, 60, { ...a, sourceId: "other", sourceStart: 0 })];
  assert.throws(() => proposeAdditions(current, fresh), /DUPLICATE/);
  assert.equal(proposeAdditions(current, fresh, true)[1].match.sourceId, "other");
  const result = applyAdditions(current, fresh, new Set([1]), true, ["s1"]);
  assert.deepEqual(result.sources, current.sources);
  assert.deepEqual(result.segments[3].match, { ...a, sourceStart: 13 });
  assert.equal(result.segments[4], current.segments[4]);
  for (const patch of [{ name: "OLD.mp4" }, { frameCount: 99 }, { width: 640, height: 360 }]) {
    const sources = [{ ...fresh.sources[0], ...patch }];
    assert.throws(() => proposeAdditions(current, { ...fresh, sources }, true), /SESSION_FILES/);
  }
  fresh.sources.push({ ...fresh.sources[0], id: "extra", name: "new.mp4" });
  assert.throws(() => proposeAdditions(current, fresh, true), /SESSION_FILES/);
});

test("reject stale references, invalid scans, normalized name collisions and out-of-range crops", () => {
  const { current, fresh } = fixture();
  assert.throws(() => proposeAdditions(current, { ...fresh, portrait: undefined }), /PORTRAIT/);
  for (const patch of [{ name: "other.mp4" }, { width: 720, height: 1280 }]) {
    assert.throws(() => proposeAdditions(current, { ...fresh, reference: { ...fresh.reference, ...patch } }), /SESSION_FILES/);
  }
  const check = (change: (e: Edit) => void, error: RegExp) => {
    const copy = structuredClone(fresh);
    change(copy);
    assert.throws(() => proposeAdditions(current, copy), error);
  };
  check(e => { e.reference.fps = 30; }, /MIXED/);
  check(e => { e.sources[0].name = "bad/file.mp4"; }, /NAME/);
  check(e => { e.sources[0].id = "s2"; }, /DUPLICATE/);
  check(e => { e.sources[0].width--; }, /WIDE/);
  check(e => { e.segments[0].match!.cropX = 877; }, /DATA/);
  check(e => { e.reference.id = "not/a/session/id"; }, /DATA/);
  current.sources[0].name = "Café.mp4";
  check(e => { e.sources[0].name = "CAFE\u0301.mp4"; }, /DUPLICATE/);
});

test("combined limits count the reference once and existing files once on rescan", () => {
  const { current, fresh } = fixture();
  const old = current.sources[0];
  old.frameCount = MAX_FRAMES - current.reference.frameCount - 300;
  assert.ok(proposeAdditions(current, fresh).length);
  old.frameCount++;
  assert.throws(() => proposeAdditions(current, fresh), /LIMIT/);
  assert.deepEqual(proposeAdditions(current, current, true), []);
  old.frameCount = 100;
  for (let i = 1; i < MAX_SOURCES; i++) current.sources.push({ ...old, id: "c"+i, name: i+".mp4" });
  assert.throws(() => proposeAdditions(current, fresh), /COUNT/);
  assert.deepEqual(proposeAdditions(current, current, true), []);
});

test("reject a split exceeding the saveable shot count without modifying the old timeline", () => {
  const { current, fresh, a } = fixture();
  current.reference.frameCount = fresh.reference.frameCount = 2*MAX_SHOTS;
  current.segments = Array.from({ length: MAX_SHOTS }, (_, i) => pending(2*i, 2*i+2));
  fresh.segments = [pending(0, 1), linked(1, 2, a), pending(2, 2*MAX_SHOTS)];
  assert.throws(() => applyAdditions(current, fresh, new Set([0])), /SESSION_LIMIT/);
  assert.equal(current.segments.length, MAX_SHOTS);
  assert.deepEqual(current.segments[0], pending(0, 2));
});
