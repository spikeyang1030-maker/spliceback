import assert from "node:assert/strict";
import test from "node:test";
import { originalSizePlan, toMlt, toRoughMlt } from "../src/core/export.ts";
import type { Edit } from "../src/core/types.ts";

function partial(): Edit {
  const reference = { id: "ref", name: "A & B.mp4", fps: 30000 / 1001, frameCount: 30, width: 360, height: 640 };
  const take = { ...reference, id: "wide", name: "take.mov", frameCount: 100, width: 1280, height: 720 };
  return {
    portrait: true, reference,
    sources: [take, { ...take, id: "hint", name: "unused.mov", width: 640, height: 360 }],
    segments: [
      { start: 0, end: 1, status: "missing", match: null, alternatives: [] },
      { start: 1, end: 11, status: "matched", alternatives: [],
        match: { sourceId: "wide", sourceStart: 90, score: .98, cropX: 300 } },
      { start: 11, end: 16, status: "ambiguous", match: null,
        alternatives: [{ sourceId: "hint", sourceStart: 50, score: .99 }] },
      { start: 16, end: 20, status: "kept", match: null, alternatives: [] },
      { start: 20, end: 30, status: "matched", alternatives: [],
        match: { sourceId: "wide", sourceStart: 4, manual: true, score: 0 } },
    ],
  };
}

test("rough V1 keeps each portrait interval replaceable and both full-length chains silent", () => {
  const edit = partial();
  const mlt = toRoughMlt(edit, "C:\\Cuts & media");
  assert.match(mlt, /<profile width="1280" height="720".*display_aspect_num="16" display_aspect_den="9".*frame_rate_num="30000" frame_rate_den="1001"/);
  assert.match(mlt, /<chain id="chain0" out="29">\s*<property name="length">30<\/property>/);
  assert.match(mlt, /<chain id="chain1" out="99">\s*<property name="length">100<\/property>/);
  assert.ok(mlt.includes('<property name="resource">C:/Cuts &amp; media/A &amp; B.mp4</property>'));
  assert.ok(mlt.includes('<property name="shotcut:caption">[Portrait fallback] A &amp; B.mp4</property>'));
  assert.ok(mlt.includes('<property name="shotcut:caption">take.mov</property>'));
  const v1 = mlt.match(/<playlist id="playlist0">[\s\S]*?<\/playlist>/)![0];
  assert.deepEqual(v1.match(/<entry [^>]+\/>/g), [
    '<entry producer="chain0" in="0" out="0"/>',
    '<entry producer="chain1" in="90" out="99"/>',
    '<entry producer="chain0" in="11" out="15"/>',
    '<entry producer="chain0" in="16" out="19"/>',
    '<entry producer="chain1" in="4" out="13"/>',
  ]);
  assert.equal(mlt.match(/name="audio_index">-1/g)?.length, 2);
  assert.match(mlt, /<track producer="playlist0" hide="audio"\/>/);
  assert.match(mlt, /<property name="resource">black<\/property>/);
  assert.doesNotMatch(mlt, /unused\.mov|<blank|<filter|<transition|shotcut:audio|astream|id="mix"/);
});

test("rough export is explicit, preserves the edit and ignores browser MP4 limits", () => {
  const edit = partial();
  Object.assign(edit.sources[0], { width: 3840, height: 2160 });
  const before = structuredClone(edit);
  const standard = toMlt(edit);
  assert.match(toRoughMlt(edit), /<profile width="3840" height="2160"/);
  assert.deepEqual(edit, before);
  assert.equal(toMlt(edit), standard);
  assert.match(standard, /<profile width="360" height="640"/);
  assert.doesNotMatch(standard, /Portrait fallback/);
  assert.equal(originalSizePlan(edit, "mlt"), null);
  assert.throws(() => toMlt(edit, "", false, true), /ORIGINAL_SIZE/);
});

test("rough MLT requires a partial portrait edit with compatible linked sources", () => {
  const plain = partial(), mixed = partial(), unresolved = partial(), complete = partial();
  delete plain.portrait;
  mixed.segments[4].match!.sourceId = "hint";
  for (const shot of unresolved.segments) {
    shot.status = "missing";
    shot.match = null;
  }
  for (const shot of complete.segments) {
    shot.status = "matched";
    shot.match ??= { sourceId: "wide", sourceStart: 0, score: 1 };
  }
  for (const edit of [plain, mixed, unresolved, complete]) {
    assert.throws(() => toRoughMlt(edit), /ORIGINAL_SIZE/);
  }
});
