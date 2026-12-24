import assert from "node:assert/strict";
import test from "node:test";
import { toMlt, toPortraitMlt } from "../src/core/export.ts";
import { cropKeyframes } from "../src/core/portrait-mlt.ts";
import type { Edit } from "../src/core/types.ts";

function fits(path: number[], keys: number[]) {
  if (keys[0] !== 0 || keys.at(-1) !== path.length - 1) return false;
  for (let k = 1; k < keys.length; k++) {
    const a = keys[k - 1], b = keys[k];
    if (!Number.isInteger(b) || b <= a) return false;
    for (let i = a + 1; i < b; i++) {
      const x = path[a] * (b - i) + path[b] * (i - a);
      if (Math.abs(x - path[i] * (b - a)) > b - a) return false;
    }
  }
  return true;
}

test("short paths use the fewest keys within one source pixel, including ties", () => {
  // Try every subset of the four interior frames for every six-frame path on this grid.
  const subsets = Array.from({ length: 16 }, (_, mask) =>
    [0, ...[1, 2, 3, 4].filter(i => mask & (1 << (i - 1))), 5]);
  for (let n = 0; n < 3 ** 6; n++) {
    const path = Array.from({ length: 6 }, (_, i) => [0, 1, 4][Math.floor(n / 3 ** i) % 3]);
    const keys = cropKeyframes(path);
    if (path.every(x => x === path[0])) {
      assert.deepEqual(keys, [0]);
    } else {
      assert.ok(fits(path, keys), String(path));
      assert.ok(!subsets.some(s => s.length < keys.length && fits(path, s)), String(path));
    }
  }
});

test("single frames, straight pans and reversals retain the necessary endpoints", () => {
  assert.deepEqual(cropKeyframes([27]), [0]);
  const frames = Array.from({ length: 900 }, (_, i) => i);
  assert.deepEqual(cropKeyframes(frames), [0, 899]);
  assert.deepEqual(cropKeyframes(frames.map(i => i % 2 * 3)), frames);
});

function fixture(): Edit {
  const take = { sourceId: "a", sourceStart: 15, score: .98 };
  return {
    portrait: true,
    reference: { id: "ref", name: "cut.mp4", fps: 24, frameCount: 12, width: 648, height: 1152 },
    sources: [{ id: "a", name: "A & B.mov", fps: 24, frameCount: 30, width: 1024, height: 576 }],
    segments: [
      { start: 0, end: 3, status: "matched", alternatives: [], match: { ...take, cropX: 0 } },
      { start: 3, end: 8, status: "matched", alternatives: [],
        match: { ...take, sourceStart: 16, score: 0, manual: true, cropPath: [4, 6, 8, 10, 12] } },
      { start: 8, end: 12, status: "matched", alternatives: [{ ...take, cropX: 42 }], match: take },
    ],
  };
}

// Follow playlist references without depending on generated producer IDs.
function entries(mlt: string, track: string) {
  const playlist = mlt.match(/<playlist\b[^>]*>[\s\S]*?<\/playlist>/g)!.find(p =>
    p.includes(`name="shotcut:name">${track}</property>`) || p.includes(`id="${track}"`))!;
  const chains = mlt.match(/<chain\b[^>]*>[\s\S]*?<\/chain>/g)!;
  return [...playlist.matchAll(/<entry producer="([^"]+)" in="(\d+)" out="(\d+)"/g)]
    .map(([, id, start, end]) => ({
      start: Number(start), end: Number(end), chain: chains.find(c => c.includes(`id="${id}"`))!,
    }));
}

test("overlapping trims have independent Shotcut filters and share a clean bin original", () => {
  const edit = fixture();
  const before = structuredClone(edit);
  const mlt = toPortraitMlt(edit, "C:\\Cuts & media", true);
  assert.match(mlt, /<profile width="648" height="1152"/);
  const v1 = entries(mlt, "V1");
  assert.deepEqual(v1.map(e => [e.start, e.end]), [[15, 17], [16, 20], [8, 11]]);
  assert.notEqual(v1[0].chain, v1[1].chain);
  const resource = 'name="resource">C:/Cuts &amp; media/A &amp; B.mov</property>';
  for (const { chain, start, end } of v1.slice(0, 2)) {
    assert.ok(chain.includes(resource));
    assert.match(chain, /name="audio_index">-1</);
    assert.match(chain, /name="mlt_service">affine</);
    assert.match(chain, new RegExp(`<filter\\b[^>]*in="${start}" out="${end}"`));
    assert.match(chain, /name="shotcut:filter">affineSizePosition</);
  }
  assert.match(v1[0].chain, /name="transition.rect">0 0 2048 1152 1</);
  assert.match(v1[1].chain, /name="transition.rect">0=-8 0 2048 1152 1;4=-24 0 2048 1152 1</);
  const originals = entries(mlt, "main_bin").filter(e => e.chain.includes(resource));
  assert.deepEqual(originals.map(e => [e.start, e.end]), [[0, 29]]);
  assert.doesNotMatch(originals[0].chain, /<filter/);
  const mix = entries(mlt, "A1");
  assert.deepEqual(mix.map(e => [e.start, e.end]), [[0, 11]]);
  assert.match(mix[0].chain, /cut\.mp4<\/property>/);
  assert.match(mix[0].chain, /name="astream">0</);
  assert.deepEqual(edit, before);
  const normal = toMlt(edit);
  assert.doesNotMatch(normal, /<filter/);
  assert.equal(entries(normal, "V1")[2].start, 15);
});

test("a stationary path at the right edge uses the even 606-pixel crop of a 1080p take", () => {
  const edit = fixture();
  Object.assign(edit.sources[0], { width: 1920, height: 1080 });
  edit.segments[1].match!.cropPath = Array(5).fill(1920 - 606);
  const { chain } = entries(toPortraitMlt(edit), "V1")[1];
  const [x, y, w, h, opacity] = chain.match(/name="transition\.rect">([^<]+)/)![1].split(" ").map(Number);
  assert.deepEqual([y, h, opacity], [0, 1152, 1]);
  assert.ok(Math.abs(w * 606 / 1920 - 648) < .001);
  assert.ok(Math.abs(x + w - 648.01) < .001);
  edit.segments[1].match!.cropPath = [0, 12, 213, 456, 1314];
  const motion = entries(toPortraitMlt(edit), "V1")[1].chain;
  const right = Number(motion.match(/;4=([-.0-9]+) 0 /)![1]);
  assert.equal(right, x);
});

test("V1 falls back to the finished interval without borrowing framing from alternatives", () => {
  for (const status of ["matched", "ambiguous", "kept", "missing"] as const) {
    const edit = fixture(), last = edit.segments[2];
    last.status = status;
    if (status !== "matched") last.match = null;
    const mlt = toPortraitMlt(edit);
    assert.doesNotMatch(mlt, /shotcut:audio/);
    const { chain, start, end } = entries(mlt, "V1")[2];
    assert.deepEqual([start, end], [8, 11]);
    assert.match(chain, /name="resource">cut\.mp4</);
    assert.doesNotMatch(chain, /<filter/);
  }
});

test("odd portrait widths can skew in the MLT affine renderer", () => {
  const edit = fixture();
  Object.assign(edit.reference, {width:405, height:720});
  assert.throws(() => toPortraitMlt(edit), /NO_FRAMING/);
  assert.match(toMlt(edit), /<profile width="405" height="720"/);
});

test("portrait export requires valid framing on at least one selected shot", () => {
  const edit = fixture();
  for (const x of [-1, 701, .5, NaN]) {
    edit.segments[0].match!.cropX = x;
    assert.throws(() => toPortraitMlt(edit));
  }
  delete edit.segments[1].match!.cropPath;
  delete edit.segments[0].match!.cropX;
  assert.throws(() => toPortraitMlt(edit));
  edit.segments[0].match!.cropX = 700;
  assert.doesNotThrow(() => toPortraitMlt(edit));
  delete edit.portrait;
  assert.throws(() => toPortraitMlt(edit));
  edit.portrait = true;
  edit.reference.width++;
  assert.throws(() => toPortraitMlt(edit));
});
