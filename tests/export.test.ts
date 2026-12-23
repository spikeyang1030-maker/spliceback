import assert from "node:assert/strict";
import test from "node:test";
import { originalSizePlan, toCsv, toMlt, toOtio, toXmeml } from "../src/core/export.ts";
import { assign } from "../src/core/review.ts";
import type { Edit } from "../src/core/types.ts";

function example(fps = 24): Edit {
  const reference = { id: "ref", name: "final.mp4", fps, frameCount: 30, width: 1920, height: 1080 };
  const source = { ...reference, id: "cam", name: "A & B #1%.mov", frameCount: 120 };
  const take = { sourceId: source.id, sourceStart: 110, score: 0.98 };
  return {
    reference, sources: [source],
    segments: [
      { start: 0, end: 10, status: "matched", match: take, alternatives: [] },
      { start: 10, end: 11, status: "ambiguous", match: null, alternatives: [take] },
      { start: 11, end: 20, status: "missing", match: null, alternatives: [] },
      { start: 20, end: 30, status: "matched", match: { ...take, sourceStart: 0 }, alternatives: [] },
    ],
  };
}

test("OTIO preserves handles and plays the reference for every unresolved frame", () => {
  const edit = example(30000 / 1001);
  const timeline = JSON.parse(toOtio(edit));
  assert.equal(timeline.tracks.children.length, 1);
  const track = timeline.tracks.children[0];
  assert.equal(track.kind, "Video");
  for (const [i, segment] of edit.segments.entries()) {
    const clip = track.children[i];
    const media = clip.media_references[clip.active_media_reference_key];
    const file = segment.match ? edit.sources[0] : edit.reference;
    assert.equal(media.target_url, encodeURIComponent(file.name));
    assert.equal(media.available_range.duration.value, file.frameCount);
    assert.equal(clip.metadata.spliceback.status, segment.status);
    assert.equal(clip.metadata.spliceback.score, segment.match?.score ?? null);
    assert.equal(clip.source_range.start_time.value, segment.match?.sourceStart ?? segment.start);
    assert.equal(clip.source_range.duration.value, segment.end - segment.start);
    assert.equal(clip.source_range.duration.rate, edit.reference.fps);
  }
});

test("OTIO optionally adds one full-length finished mix without changing V1", () => {
  const edit = assign(example(30000 / 1001), 3, null);
  edit.reference.name = "成片 #1%.mp4";
  const before = toOtio(edit);
  assert.equal(before, toOtio(edit, "", false));
  const mixed = JSON.parse(toOtio(edit, "", true));
  const audio = mixed.tracks.children.pop();
  assert.deepEqual(mixed, JSON.parse(before));
  assert.equal(audio.name, "A1");
  assert.equal(audio.kind, "Audio");
  assert.equal(audio.children.length, 1);
  const clip = audio.children[0];
  const media = clip.media_references[clip.active_media_reference_key];
  assert.equal(media.target_url, encodeURIComponent(edit.reference.name));
  assert.deepEqual(clip.source_range, media.available_range);
  assert.deepEqual(clip.source_range.start_time, mixed.global_start_time);
  assert.equal(clip.source_range.duration.value, edit.reference.frameCount);
  assert.equal(clip.source_range.duration.rate, edit.reference.fps);
});

test("MLT reuses the finished file for A1 without changing the muted V1 playlist", () => {
  const edit = assign(example(),3,null);
  edit.reference.name = "成片 & mix.mp4";
  const solo = toMlt(edit, "C:\\A & B");
  const pair = toMlt(edit, "C:\\A & B",true);
  assert.equal(solo, toMlt(edit,"C:\\A & B",false));
  assert.doesNotMatch(solo,/shotcut:audio|id="mix"/);
  const v1 = /<playlist id="playlist0">[\s\S]*?<\/playlist>/;
  assert.equal(pair.match(v1)?.[0], solo.match(v1)?.[0]);
  assert.match(pair, /<chain id="mix" out="29">[\s\S]*?resource">C:\/A &amp; B\/成片 &amp; mix\.mp4/);
  assert.match(pair, /<property name="video_index">-1<\/property>/);
  assert.match(pair, /<property name="astream">0<\/property>/);
  assert.match(pair, /shotcut:audio">1[\s\S]*?<entry producer="mix" in="0" out="29"\/>/);
  assert.match(pair, /<track producer="playlist0" hide="audio"\/>/);
  assert.match(pair, /<track producer="playlist1" hide="video"\/>/);
});

function proxyEdit(width = 1920, height = 1080) {
  const edit = example(30000 / 1001);
  Object.assign(edit.reference, { width: 640, height: 360 });
  Object.assign(edit.sources[0], { width, height });
  edit.sources.push({ ...edit.sources[0], id: "b", name: "B.mov" });
  edit.segments[3].match = { sourceId: "b", sourceStart: 3, manual: true, score: 0 };
  return edit;
}

test("MLT can change only the profile while preserving the exact V1 and A1 reference intervals", () => {
  const edit = assign(proxyEdit(), 0, null);
  // The first take is now unused except for alternatives on kept and ambiguous shots.
  edit.sources[0].width = 2048;
  assert.deepEqual(originalSizePlan(edit, "mlt"), {
    width: 1920, height: 1080, matchedFrames: 10, referenceFrames: 20, available: true,
  });
  for (const mix of [false, true]) {
    const normal = toMlt(edit, "", mix);
    assert.equal(normal, toMlt(edit, "", mix, false));
    assert.match(normal, /<profile width="640" height="360"/);
    assert.equal(toMlt(edit, "", mix, true),
      normal.replace('width="640" height="360"', 'width="1920" height="1080"'));
  }
  assert.equal(originalSizePlan(edit, "xml")?.available, false);
  assert.throws(() => toXmeml(edit, "", true), /ORIGINAL_SIZE/);
});

test("XML allows original dimensions only for a fully linked sequence, including manual matches", () => {
  let edit = proxyEdit();
  const take = edit.segments[0].match;
  edit = assign(assign(edit, 1, take), 2, take);
  assert.deepEqual(originalSizePlan(edit, "xml"), {
    width: 1920, height: 1080, matchedFrames: 30, referenceFrames: 0, available: true,
  });
  const normal = toXmeml(edit);
  assert.equal(normal, toXmeml(edit, "", false));
  const small = "<width>640</width><height>360</height>";
  const large = "<width>1920</width><height>1080</height>";
  assert.ok(normal.includes(small));
  assert.equal(toXmeml(edit, "", true), normal.replace(small, large));
  assert.equal(originalSizePlan(edit, "otio"), null);
  assert.equal(originalSizePlan(edit, "csv"), null);
  const kept = assign(edit, 1, null);
  assert.equal(originalSizePlan(kept, "mlt")?.referenceFrames, 1);
  assert.throws(() => toXmeml(kept, "", true), /ORIGINAL_SIZE/);
});

test("require at least one match and a common higher resolution with the same aspect ratio", () => {
  const unused = assign(assign(proxyEdit(), 0, null), 3, null);
  const mixed = proxyEdit();
  Object.assign(mixed.sources[1], { width: 1280, height: 720 });
  for (const edit of [unused, mixed, example(), proxyEdit(320,180), proxyEdit(1921,1080), proxyEdit(1080,1920)]) {
    assert.equal(originalSizePlan(edit, "mlt"), null);
    assert.throws(() => toMlt(edit, "", false, true), /ORIGINAL_SIZE/);
    assert.throws(() => toXmeml(edit, "", true), /ORIGINAL_SIZE/);
  }
  const portrait = proxyEdit(1080,1920);
  Object.assign(portrait.reference, {width:360, height:640});
  assert.match(toMlt(portrait, "", false, true), /width="1080" height="1920".*display_aspect_num="9" display_aspect_den="16"/);
  portrait.sources[0].width = NaN;
  assert.throws(() => originalSizePlan(portrait, "mlt"), /DATA/);
  assert.throws(() => toMlt(portrait, "", false, true), /DATA/);
});

test("explicitly kept shots export the exact reference interval with no similarity score", () => {
  const edit = assign(example(),3,null);
  const clip = JSON.parse(toOtio(edit)).tracks.children[0].children[3];
  assert.deepEqual(clip.metadata.spliceback, {status:"kept",manual:true,score:null});
  assert.equal(clip.media_references.DEFAULT_MEDIA.target_url,"final.mp4");
  assert.equal(clip.source_range.start_time.value,20);
  assert.equal(clip.source_range.duration.value,10);
  assert.equal(toCsv(edit).split("\r\n")[4],'20,30,kept,"final.mp4",20,30,');
  assert.match(toXmeml(edit),/\[KEPT\] final\.mp4[\s\S]*<in>20<\/in><out>30<\/out>/);
  assert.ok(toMlt(edit).includes('<entry producer="chain1" in="20" out="29"/>'));
});

test("XMEML retains half-open cuts, distinct clip IDs and shared file definitions", () => {
  const edit = example(24000 / 1001);
  edit.reference.name = `cut & <"x">'.mov`;
  const xml = toXmeml(edit);
  assert.ok(xml.includes("<timebase>24</timebase><ntsc>TRUE</ntsc>"));
  assert.ok(xml.includes("[AMBIGUOUS] cut &amp; &lt;&quot;x&quot;&gt;&apos;.mov"));
  assert.ok(xml.includes("[MISSING]"));
  const compact = xml.replace(/>\s+</g, "><");
  assert.ok(compact.includes("<start>0</start><end>10</end><in>110</in><out>120</out>"));
  assert.ok(compact.includes("<start>10</start><end>11</end><in>10</in><out>11</out>"));
  assert.equal(xml.match(/<pathurl>/g)?.length, 2);
  assert.ok(xml.includes('<file id="file-1"/>'));
  assert.equal(new Set(xml.match(/<clipitem id="[^"]+"/g)).size, 4);
  assert.throws(() => toXmeml(example(27.4)), /frame rate/);
});

test("both timelines escape local path components and keep relative filenames by default", () => {
  const edit = example();
  const name = "A%20%26%20B%20%231%25.mov";
  for (const [root, prefix] of [
    ["", ""],
    ["D:\\片 源\\", "file:///D:/%E7%89%87%20%E6%BA%90/"],
    ["C:/Media #1/./", "file:///C:/Media%20%231/"],
    ["/Volumes/5%?/", "file:///Volumes/5%25%3F/"],
    ["/", "file:///"],
  ]) {
    assert.ok(toOtio(edit, root).includes('"' + prefix + name + '"'));
    assert.ok(toXmeml(edit, root).includes("<pathurl>" + prefix + name + "</pathurl>"));
  }
  for (const root of ["../", "C:folder", "https://example.org"]) {
    assert.throws(() => toOtio(edit, root), /absolute local/);
  }
});

test("CSV quotes filenames, guards against spreadsheet formulas and omits unresolved scores", () => {
  const edit = example();
  edit.sources[0].name = '=a,"b".mp4';
  const lines = toCsv(edit).split("\r\n");
  assert.equal(lines[1], `0,10,matched,"'=a,""b"".mp4",110,120,0.98`);
  assert.equal(lines[2], '10,11,ambiguous,"final.mp4",10,11,');
  assert.equal(lines[3], '11,20,missing,"final.mp4",11,20,');
  for (const prefix of ["+", "  -", "@", "\t", "\n", "＝"]) {
    edit.sources[0].name = prefix + "1.mov";
    assert.ok(toCsv(edit).includes(`matched,"'${prefix}1.mov"`));
  }
});

test("manual matches use the selected frames without reporting a similarity score", () => {
  const edit = example();
  edit.segments[0].match!.manual = true;
  const clip = JSON.parse(toOtio(edit)).tracks.children[0].children[0];
  assert.deepEqual(clip.metadata.spliceback, { status: "matched", manual: true, score: null });
  assert.equal(clip.source_range.start_time.value, 110);
  assert.equal(toCsv(edit).split("\r\n")[1], '0,10,matched,"A & B #1%.mov",110,120,');
});

test("MLT links whole chains and converts a one-frame fallback to inclusive in and out", () => {
  const plan = example(30000/1001);
  const mlt = toMlt(plan, "C:\\电影 & media");
  assert.match(mlt, /frame_rate_num="30000" frame_rate_den="1001"/);
  assert.match(mlt, /display_aspect_num="16" display_aspect_den="9"/);
  assert.ok(mlt.includes("C:/电影 &amp; media/A &amp; B #1%.mov"));
  assert.equal(mlt.match(/<chain id=/g)?.length, 2);
  assert.ok(mlt.includes('<property name="xml_retain">1</property>'));
  assert.ok(mlt.includes('<chain id="chain0" out="119">'));
  const track = mlt.split('<playlist id="playlist0">')[1].split('</playlist>')[0];
  assert.deepEqual([...track.matchAll(/<entry producer="(.*?)" in="(\d+)" out="(\d+)"/g)].map(x=>x.slice(1)),
    [["chain0","110","119"],["chain1","10","10"],["chain1","11","19"],["chain0","0","9"]]);
  assert.ok(mlt.includes('<tractor id="tractor0" in="0" out="29">'));
  assert.throws(()=>toMlt(plan,"relative"));
  plan.sources[0].name = "color:blue.mp4";
  assert.throws(()=>toMlt(plan), /NAME/);
});

test("refuse invalid edits rather than silently shifting the timeline", () => {
  for (const write of [toOtio, toXmeml, toCsv, toMlt]) {
    const edit = example();
    edit.segments[0].match!.sourceStart++;
    assert.throws(() => write(edit));
    edit.segments[0].match!.sourceStart--;
    edit.segments[1].start++;
    assert.throws(() => write(edit));
    edit.segments[1].start--;
    edit.sources[0].name = "../other.mov";
    assert.throws(() => write(edit));
  }
});
