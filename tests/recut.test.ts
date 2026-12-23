import assert from "node:assert/strict";
import test from "node:test";
import demo from "../demo/manifest.json" with { type: "json" };
import { toMlt, toSourceMlt } from "../src/core/export.ts";
import { recut } from "../src/core/recut.ts";
import type { Edit } from "../src/core/types.ts";

function example(): Edit {
  const reference = { id: "r", name: demo.reference, fps: demo.fps, frameCount: 240, width: 640, height: 360 };
  const sources = demo.sources.map((name, i) => ({ ...reference, id: "s" + i, name, frameCount: 168 }));
  return {
    reference, sources,
    segments: demo.cuts.map(({ start, end, source, sourceStart }) => ({
      start, end, status: "matched",
      match: { sourceId: sources.find(s => s.name === source)!.id, sourceStart, score: .98 },
      alternatives: [{ sourceId: "s1", sourceStart: 100, score: .7 }],
    })),
  };
}

const unchanged = () => demo.cuts.map(() => ({ before: 0, after: 0 }));

test("restore two seconds before the lighthouse and export only muted source footage", () => {
  const original = example();
  const changes = unchanged();
  changes[4].before = 48;
  const edit = recut(original, changes);
  assert.deepEqual(edit.reference, { ...original.reference, frameCount: 288 });
  assert.deepEqual(edit.sources, original.sources);
  assert.deepEqual(edit.segments[4], {
    start: 184, end: 288, status: "matched", alternatives: [],
    match: { sourceId: "s0", sourceStart: 14, manual: true, score: 0 },
  });
  assert.ok(edit.segments.every(s => !s.alternatives.length));
  assert.deepEqual(edit.segments[0].match, original.segments[0].match);
  assert.deepEqual(original, example());

  const mlt = toMlt(edit, "", false);
  assert.doesNotMatch(mlt, /reference\.mp4|playlist1|id="mix"|shotcut:audio/);
  assert.deepEqual([...mlt.matchAll(/name="resource">([^<]+)/g)].map(m => m[1]),
    ["mesa.mp4", "alpine.mp4", "moonrise.mp4", "black"]);
  assert.equal(mlt.match(/name="audio_index">-1</g)?.length, 3);
  assert.match(mlt, /<track producer="playlist0" hide="audio"\/>/);
  assert.match(mlt, /<entry producer="chain2" in="14" out="117"\/>/);
  assert.match(mlt, /<tractor id="tractor0" in="0" out="287">/);
});

test("camera sound moves with V1 even if the total duration did not change", () => {
  const changes = unchanged();
  changes[4] = { before: 1, after: -1 };
  const edit = recut(example(), changes);
  const xml = toSourceMlt(edit);
  assert.equal(edit.reference.frameCount, 240);
  assert.doesNotMatch(xml, /reference\.mp4|playlist1|audio_index|hide="audio"|shotcut:audio/);
  assert.equal(xml.match(/name="astream">0</g)?.length, 3);
  assert.match(xml, /<entry producer="chain2" in="61" out="116"\/>/);
  assert.match(xml, /<track producer="playlist0"\/>/);
  assert.match(xml, /name="b_track">1</);
  assert.match(toMlt(edit), /hide="audio"/);
});

test("camera sound cannot accidentally fall back to the finished movie", () => {
  for (const status of ["missing", "ambiguous", "kept"] as const) {
    const edit = example();
    edit.segments[1] = { ...edit.segments[1], status, match: null };
    assert.throws(() => toSourceMlt(edit), /RECUT_UNMATCHED/);
  }
});

test("trim both sides to a single frame and ripple all following shots", () => {
  const changes = unchanged();
  changes[1] = { before: -20, after: -31 };
  const edit = recut(example(), changes);
  assert.equal(edit.reference.frameCount, 189);
  assert.deepEqual(edit.segments.map(s => [s.start, s.end, s.match!.sourceStart]), [
    [0, 42, 24], [42, 43, 102], [43, 91, 97], [91, 133, 24], [133, 189, 62],
  ]);
  assert.match(toMlt(edit), /<entry producer="chain1" in="102" out="102"\/>/);
});

test("combine extensions to source boundaries with a same-length slip", () => {
  const changes = unchanged();
  changes[0].before = 24;
  changes[1].after = 34;
  changes[2] = { before: -10, after: 10 };
  const edit = recut(example(), changes);
  assert.equal(edit.reference.frameCount, 298);
  assert.deepEqual(edit.segments.map(s => [s.start, s.end, s.match!.sourceId, s.match!.sourceStart, !!s.match!.manual]), [
    [0, 66, "s2", 0, true], [66, 152, "s1", 82, true], [152, 200, "s2", 107, true],
    [200, 242, "s1", 24, false], [242, 298, "s0", 62, false],
  ]);
});

test("reject unresolved or kept shots even when they have candidates and no adjustments", () => {
  for (const status of ["missing", "ambiguous", "kept"] as const) {
    const original = example();
    original.segments[2] = { ...original.segments[2], status, match: null };
    assert.throws(() => recut(original, unchanged()), /RECUT_UNMATCHED/);
  }
});

test("reject missing, extra, fractional, unsafe and out-of-range adjustments", () => {
  const original = example();
  assert.throws(() => recut(original, unchanged().slice(1)), /RECUT_ADJUSTMENT/);
  assert.throws(() => recut(original, unchanged().concat(unchanged())), /RECUT_ADJUSTMENT/);
  assert.throws(() => recut(original, new Array(5)), /RECUT_ADJUSTMENT/);
  for (const n of [.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    const changes = unchanged();
    changes[0].before = n;
    assert.throws(() => recut(original, changes), /RECUT_ADJUSTMENT/);
  }
  for (const [before, after] of [[25, 0], [0, 103], [-21, -21], [0, -43]]) {
    const changes = unchanged();
    changes[0] = { before, after };
    assert.throws(() => recut(original, changes), /RECUT_RANGE/);
  }
  assert.deepEqual(original, example());
});

test("reject overflow of the accumulated timeline even with valid source ranges", () => {
  const original = example();
  original.sources[2].frameCount = Number.MAX_SAFE_INTEGER;
  const changes = unchanged();
  changes[0].after = Number.MAX_SAFE_INTEGER - 66;
  assert.throws(() => recut(original, changes), /RECUT_RANGE/);
});
