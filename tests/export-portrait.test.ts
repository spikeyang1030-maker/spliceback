import { mp4Limit } from "../src/core/recut.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { originalSizePlan, toMlt, toSourceMlt, toXmeml } from "../src/core/export.ts";
import type { Edit } from "../src/core/types.ts";

function portraitEdit(): Edit {
  const reference = { id: "ref", name: "vertical.mp4", fps: 24, frameCount: 24, width: 1080, height: 1920 };
  const take = { id: "a", name: "a.mov", fps: 24, frameCount: 60, width: 640, height: 360 };
  return {
    portrait: true, reference,
    sources: [take, { ...take, id: "b", name: "b.mov" },
      { ...take, id: "unused", name: "unused.mov", width: 3840, height: 2160 }],
    segments: [
      { start: 0, end: 10, status: "matched", alternatives: [],
        match: { sourceId: "a", sourceStart: 50, score: .98, cropX: 42 } },
      { start: 10, end: 24, status: "matched", alternatives: [],
        match: { sourceId: "b", sourceStart: 3, score: 0, manual: true } },
    ],
  };
}

test("wide project size uses only confirmed originals, even when smaller than the portrait edit", () => {
  const edit = portraitEdit();
  for (const format of ["mlt", "xml"]) {
    assert.deepEqual(originalSizePlan(edit, format), {
      width: 640, height: 360, matchedFrames: 24, referenceFrames: 0, available: true,
    });
  }
  assert.equal(originalSizePlan(edit, "otio"), null);
  assert.equal(originalSizePlan(edit, "csv"), null);
});

test("wide MLT preserves the full takes, inclusive cuts and optional finished mix", () => {
  const edit = portraitEdit();
  const normal = toMlt(edit, "", true);
  assert.match(normal, /<profile width="1080" height="1920".*display_aspect_num="9" display_aspect_den="16"/);
  const wide = toMlt(edit, "", true, true);
  assert.equal(wide, normal.replace('width="1080" height="1920"', 'width="640" height="360"')
    .replace('display_aspect_num="9" display_aspect_den="16"', 'display_aspect_num="16" display_aspect_den="9"'));
  assert.match(wide, /<entry producer="chain0" in="50" out="59"\/>\s*<entry producer="chain1" in="3" out="16"\/>/);
  assert.match(wide, /shotcut:audio">1[\s\S]*?<entry producer="mix" in="0" out="23"\/>/);
  assert.doesNotMatch(wide, /<filter|unused\.mov/);
  const linked = toSourceMlt(edit, true);
  assert.match(linked, /<profile width="640" height="360"/);
  assert.doesNotMatch(linked, /id="mix"|hide="audio"/);
});

test("wide XML changes only the sequence dimensions and keeps exclusive ends", () => {
  const edit = portraitEdit();
  const normal = toXmeml(edit);
  const portrait = "<width>1080</width><height>1920</height>";
  assert.ok(normal.includes(portrait));
  const wide = toXmeml(edit, "", true);
  assert.equal(wide, normal.replace(portrait, "<width>640</width><height>360</height>"));
  assert.match(wide, /<start>0<\/start><end>10<\/end>\s*<in>50<\/in><out>60<\/out>/);
  assert.match(wide, /<start>10<\/start><end>24<\/end>\s*<in>3<\/in><out>17<\/out>/);
});

function unavailable(edit: Edit) {
  assert.equal(originalSizePlan(edit, "mlt"), null);
  assert.equal(originalSizePlan(edit, "xml"), null);
  assert.throws(() => toMlt(edit, "", false, true), /ORIGINAL_SIZE/);
  assert.throws(() => toXmeml(edit, "", true), /ORIGINAL_SIZE/);
}

test("wide export requires explicit portrait recovery and uniform 16:9 sources for a 9:16 edit", () => {
  const unflagged = portraitEdit();
  delete unflagged.portrait;
  unavailable(unflagged);
  const mixed = portraitEdit();
  Object.assign(mixed.sources[1], { width: 1280, height: 720 });
  unavailable(mixed);
  const wrongReference = portraitEdit();
  wrongReference.reference.height--;
  unavailable(wrongReference);
  const wrongSources = portraitEdit();
  for (const take of wrongSources.sources) take.width--;
  unavailable(wrongSources);
});

test("one unlinked or kept shot rules out wide export, even with a landscape alternative", () => {
  for (const status of ["missing", "ambiguous", "kept"] as const) {
    const edit = portraitEdit();
    const shot = edit.segments[0];
    edit.segments[0] = { ...shot, status, match: null, alternatives: [shot.match!] };
    unavailable(edit);
    assert.match(toMlt(edit), /<profile width="1080" height="1920"/);
  }
});

test("MP4 eligibility follows the current cut, independently of project size", () => {
  const edit = portraitEdit();
  assert.equal(mp4Limit(edit), "");
  edit.segments[0].match!.sourceId = "unused";
  assert.equal(mp4Limit(edit), "RENDER_SIZE");
  edit.segments[1].match!.sourceId = "unused";
  assert.ok(originalSizePlan(edit, "mlt")?.available);
  assert.equal(mp4Limit(edit), "");
  const { reference } = edit;
  Object.assign(edit.sources[2], { width: 1920, height: 1080 });
  Object.assign(reference, { frameCount: 7200, fps: 60 });
  assert.equal(mp4Limit(edit), "");
  reference.frameCount++;
  assert.equal(mp4Limit(edit), "RENDER_LIMIT");
  Object.assign(reference, { frameCount: 2881, fps: 24 });
  assert.equal(mp4Limit(edit), "RENDER_LIMIT");
});

test("full UHD cuts have their own time budget, measured on the actual frame grid", () => {
  const edit = portraitEdit();
  for (const shot of edit.segments) shot.match!.sourceId = "unused";
  for (const [fps,frames] of [[30,900],[30000/1001,899],[24,720]]) {
    Object.assign(edit.reference, {fps,frameCount:frames});
    assert.equal(mp4Limit(edit), "");
    edit.reference.frameCount++;
    assert.equal(mp4Limit(edit), "RENDER_UHD_LIMIT");
  }
  Object.assign(edit.reference, {fps:60,frameCount:24});
  assert.equal(mp4Limit(edit), "RENDER_UHD_LIMIT");
  for (const [width,height] of [[4096,2160],[2560,1440],[2160,3840],[3840,2158]]) {
    Object.assign(edit.sources[2], {width,height});
    assert.equal(mp4Limit(edit), "RENDER_SIZE");
  }
});
