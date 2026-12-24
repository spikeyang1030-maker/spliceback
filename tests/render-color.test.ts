import assert from "node:assert/strict";
import test from "node:test";
import { convert170To709, sourceColor } from "../src/core/render-color.ts";

const sd = {matrix:"smpte170m", primaries:"smpte170m", transfer:"smpte170m"} as const;
const hd = {matrix:"bt709", primaries:"bt709", transfer:"bt709"} as const;

test("infer SMPTE 170M only for unlabelled SD AVC, using height before rotation", () => {
  const fallback = sourceColor("avc",360,{fullRange:false});
  assert.ok(fallback.assume601);
  assert.equal(fallback.profile,sourceColor("avc",1080,sd).profile);
  assert.ok(sourceColor("avc",718,{}).assume601);
  assert.equal(sourceColor("avc",720,{}).profile,sourceColor("avc",360,hd).profile);
  for (const codec of ["hevc","vp9","av1",null]) {
    assert.equal(sourceColor(codec,360,{}).assume601,false);
  }
});

test("honour explicit and partial tags, and distinguish range, matrix and primaries", () => {
  for (const color of [hd,sd,{matrix:"bt709"},{primaries:"bt709"},{transfer:"bt709"},{fullRange:true}] as const) {
    assert.equal(sourceColor("avc",360,color).assume601,false);
  }
  const profile = (color: VideoColorSpaceInit) => sourceColor("avc",360,color).profile;
  assert.notEqual(profile(hd),profile({...hd,fullRange:true}));
  assert.notEqual(profile(hd),profile({...hd,primaries:"smpte170m"}));
  assert.notEqual(profile(hd),profile({...hd,matrix:"smpte170m"}));
  assert.equal(profile({...hd,transfer:"iec61966-2-1"}),null);
  assert.equal(profile({...hd,primaries:"bt470bg"}),null);
});

test("a D65 grey ramp and alpha are unchanged", () => {
  const ramp = Uint8ClampedArray.from({length:256*4}, (_,i)=>i%4===3 ? (i%251) : i>>2);
  const copy = ramp.slice();
  convert170To709(copy);
  assert.deepEqual(copy,ramp);
});

test("convert SMPTE-C primary colours in linear light, clipping out-of-gamut blue", () => {
  const pixels = new Uint8ClampedArray([255,0,0,19, 0,255,0,47, 0,0,255,61, 73,179,203,73]);
  convert170To709(pixels);
  assert.deepEqual([...pixels],[247,20,0,19, 48,251,0,47, 12,19,255,61, 84,178,203,73]);
});
