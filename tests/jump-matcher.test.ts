import assert from "node:assert/strict";
import { test } from "node:test";
import { DETAIL_STRIDE, DetailSampler, stepAgreement } from "../src/core/detail.ts";
import { matchTimeline } from "../src/core/match.ts";
import { validateEdit } from "../src/core/timing.ts";
import { GRID_W, STRIDE, type Track } from "../src/core/types.ts";

// The pan moves slowly in RGB. Opposite brightness changes on each side
// of a cell cancel in its mean, but leave a distinctive temporal signature.
// Sample the edit separately so the skip and hold produce real cut deltas.
function pan(id: string, frameCount: number, speed: number, frameAt: (t: number) => number,
             rounding = 0): Track {
  const width = 192, height = 108;
  const rgba = new Uint8ClampedArray(width * height * 4).fill(255);
  const pixels = new Uint8Array(frameCount * STRIDE);
  const detail = new Uint8Array(frameCount * DETAIL_STRIDE);
  const sampler = new DetailSampler();
  for (let t = 0; t < frameCount; t++) {
    const frame = frameAt(t);
    for (let i = 0; i < DETAIL_STRIDE; i++) {
      const mean = Math.round(120 + 50 * Math.sin(i * 0.26 + frame * speed))
        + (i % 2 ? rounding : -rounding);
      const contrast = Math.round(2 * Math.sin(i * 0.03 * frame));
      const offset = t * STRIDE + i * 3;
      pixels.fill(mean, offset, offset + 3);
      const origin = (Math.floor(i / GRID_W) * width + i % GRID_W) * 12;
      for (let y = 0; y < 12; y++) {
        for (let x = 0; x < 12; x++) {
          const p = (origin + y * width + x) * 4;
          rgba[p] = rgba[p + 1] = rgba[p + 2] = mean + (x < 6 ? contrast : -contrast);
        }
      }
    }
    sampler.sample(rgba, detail, t * DETAIL_STRIDE);
  }
  return { id, name: id + ".mp4", fps: 30, frameCount, width, height, pixels, detail };
}

function fixture(speed: number, rounding: number) {
  const source = pan("camera", 155, speed, t => t);
  const reference = pan("edit", 117, speed, t => t + (t >= 41 && t < 74 ? 18 : 17), rounding);
  return { source, reference };
}

const clean = fixture(0.003, 0);
const rounded = fixture(0.008, 1);

for (const [status, { source, reference }] of [["matched", clean], ["ambiguous", rounded]] as const) {
  test(`motion recovers a skip and a hold inside one ${status} RGB interval`, () => {
    const coarse = matchTimeline({ ...reference, detail: undefined }, [source]);
    assert.deepEqual(coarse.map(s => [s.start, s.end, s.status]), [[0, 117, status]]);

    const segments = matchTimeline(reference, [source]);
    validateEdit({ reference, sources: [source], segments });
    assert.deepEqual(segments.map(s => [s.start, s.end, s.status, s.match?.sourceStart]), [
      [0, 41, "matched", 17],
      [41, 74, "matched", 59],
      [74, 117, "matched", 91],
    ]);
  });
}

test("a duplicate source keeps the jump sequence under review", () => {
  const { source, reference } = clean;
  const sources = [source, { ...source, id: "copy", name: "copy.mp4" }];
  const segments = matchTimeline(reference, sources);
  validateEdit({ reference, sources, segments });
  for (const segment of segments) {
    assert.equal(segment.status, "ambiguous");
    assert.deepEqual(new Set(segment.alternatives.map(c => c.sourceId)), new Set(["camera", "copy"]));
  }
});

test("motion does not introduce jump cuts across different resolutions", () => {
  const { source, reference } = clean;
  const proxy = { ...reference, width: reference.width / 2, height: reference.height / 2 };
  assert.deepEqual(matchTimeline(proxy, [source]),
    matchTimeline({ ...proxy, detail: undefined }, [source]));
});

test("no motion evidence keeps the RGB cut even when no constant offset fits", () => {
  const make = (id:string, count:number, at:(t:number) => number): Track => ({
    id, name:id + ".mp4", fps:24, width:192, height:108, frameCount:count,
    pixels:Uint8Array.from({length:count * STRIDE}, (_,i) =>
      20 + 5 * at(Math.floor(i / STRIDE)) + (i % 2) * 20),
    detail:new Uint8Array(count * DETAIL_STRIDE).fill(0x77),
  });
  const source = make("source", 40, t => t);
  const ref = make("ref", 41, t => t - Number(t >= 18));
  const segments = matchTimeline(ref,[source]);
  assert.deepEqual(segments.map(s => [s.start,s.end,s.match?.sourceStart]), [[0,18,0],[18,41,17]]);
});

test("a brief third offset at a cut cannot be silently absorbed into either neighbor", () => {
  const source = rounded.source;
  for (const [distance,length] of [[2,1],[3,2]]) {
    const frame = (t:number) => t + 17 + (t < 38 ? 0 : t < 78 ? distance : t < 78 + length ? -distance : 0);
    const reference = pan("edit",117,0.008,frame,1);
    const segments = matchTimeline(reference,[source]);
    validateEdit({reference, sources:[source], segments});
    assert.ok(segments.some(s => s.start === 38));
    for (const {start,end,match} of segments) {
      if (!match) continue;
      for (let t = start; t < end; t++) {
        assert.equal(match.sourceStart + t - start, frame(t), "wrong automatic frame " + t);
      }
    }
  }
});

test("an offset change after the first or before the last frame does not borrow a strong interior match", () => {
  const source = rounded.source;
  for (const [start,end] of [[1,78],[38,116]]) {
    const frame = (t:number) => t + 17 + Number(t >= start && t < end);
    const reference = pan("edit",117,0.008,frame,1);
    const segments = matchTimeline(reference,[source]);
    validateEdit({reference, sources:[source], segments});
    for (const {start:a,end:b,match} of segments) {
      if (!match) continue;
      for (let t = a; t < b; t++) assert.equal(match.sourceStart + t - a, frame(t));
    }
  }
});

test("weak last-frame motion can still rule out the nearby alternatives", () => {
  const { source, reference } = rounded;
  const detail = reference.detail!.slice();
  // Erase most of the last change, keeping a scattered set of cells.
  for (let i = detail.length - DETAIL_STRIDE; i < detail.length; i++) {
    if ((i - detail.length + DETAIL_STRIDE) % 10 >= 4) detail[i] = 0x77;
  }
  const score = stepAgreement(detail,source.detail!,116,133,true);
  assert.ok(score > 0.4 && score < 0.6);
  const shots = matchTimeline({...reference,detail},[source]);
  assert.deepEqual(shots.map(s => [s.start,s.match?.sourceStart]), [[0,17],[41,59],[74,91]]);
});
