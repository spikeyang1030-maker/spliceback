import assert from "node:assert/strict";
import test from "node:test";
import { toAudioMlt, toMlt } from "../src/core/export.ts";
import type { Edit } from "../src/core/types.ts";

function example(): Edit {
  const reference = { id: "mix", name: "节目 & mix.mp3", fps: 30000 / 1001, frameCount: 30, width: 1920, height: 1080 };
  const camera = { ...reference, id: "camera", name: "A & B.mp4", frameCount: 120 };
  const take = { sourceId: camera.id, sourceStart: 110, score: 0.99 };
  return {
    reference, sources: [camera],
    segments: [
      { start: 0, end: 3, status: "missing", match: null, alternatives: [] },
      { start: 3, end: 13, status: "matched", match: take, alternatives: [] },
      { start: 13, end: 14, status: "ambiguous", match: null, alternatives: [take] },
      { start: 14, end: 20, status: "missing", match: null, alternatives: [] },
      { start: 20, end: 29, status: "matched", match: { ...take, sourceStart: 0 }, alternatives: [] },
      { start: 29, end: 30, status: "missing", match: null, alternatives: [] },
    ],
  };
}

test("V1 keeps the camera handles and exact gaps, even beside a one-frame alternative", () => {
  const mlt = toAudioMlt(example(), "C:\\A & B");
  assert.match(mlt, /width="1920" height="1080".*frame_rate_num="30000" frame_rate_den="1001"/);
  assert.match(mlt, /<chain id="chain0" out="119">[\s\S]*?resource">C:\/A &amp; B\/A &amp; B\.mp4/);
  assert.equal(mlt.match(/<chain id=/g)?.length, 2);
  const video = mlt.split('<playlist id="playlist0">')[1].split('</playlist>')[0];
  assert.deepEqual(video.match(/<(?:entry|blank) [^>]+>/g), [
    '<blank length="3"/>',
    '<entry producer="chain0" in="110" out="119"/>',
    '<blank length="1"/>',
    '<blank length="6"/>',
    '<entry producer="chain0" in="0" out="8"/>',
    '<blank length="1"/>',
  ]);
  assert.match(mlt, /<property name="audio_index">-1<\/property>/);
  assert.match(mlt, /<track producer="playlist0" hide="audio"\/>/);
});

test("A1 plays the finished audio once from frame zero through the final frame", () => {
  const mlt = toAudioMlt(example());
  assert.match(mlt, /<chain id="mix" out="29">[\s\S]*?resource">节目 &amp; mix\.mp3/);
  assert.match(mlt, /<property name="video_index">-1<\/property>/);
  assert.match(mlt, /<property name="astream">0<\/property>/);
  const audio = mlt.split('<playlist id="playlist1">')[1].split('</playlist>')[0];
  assert.deepEqual(audio.match(/<(?:entry|blank) [^>]+>/g), ['<entry producer="mix" in="0" out="29"/>']);
  assert.match(mlt, /<track producer="playlist1" hide="video"\/>/);
  assert.match(mlt, /<tractor id="tractor0" in="0" out="29">/);
});

test("an entirely unresolved edit retains A1 with no camera or substitute video", () => {
  const edit = example();
  edit.reference.name = "mix.wav";
  edit.segments = [{ start: 0, end: 30, status: "missing", match: null, alternatives: [] }];
  const mlt = toAudioMlt(edit);
  assert.doesNotMatch(mlt, /chain0|\.mp4/);
  assert.match(mlt, /<blank length="30"\/>/);
  assert.match(mlt, /resource">mix\.wav/);
  assert.match(mlt, /shotcut:audio">1[\s\S]*?<entry producer="mix" in="0" out="29"\/>/);
});

test("a fully matched edit shares the existing muted picture and mix export", () => {
  const edit = example();
  edit.segments = [{ ...edit.segments[4], start: 0, end: 30 }];
  assert.equal(toAudioMlt(edit), toMlt(edit, "", true));
});

test("reject kept pictures, invalid camera profiles and broken timelines", () => {
  const edit = example();
  assert.throws(() => toAudioMlt(edit, "../media"));
  assert.throws(() => toAudioMlt({ ...edit, sources: [...edit.sources, { ...edit.sources[0], id: "b", name: "B.mp4" }] }));
  assert.throws(() => toAudioMlt({ ...edit, reference: { ...edit.reference, width: 640 } }));
  edit.segments[0].status = "kept";
  assert.throws(() => toAudioMlt(edit));
  edit.segments[0].status = "missing";
  edit.segments[1].match!.sourceStart++;
  assert.throws(() => toAudioMlt(edit));
});
