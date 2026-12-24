import assert from "node:assert/strict";
import { test } from "node:test";
import { createView, CropSearch, STRIP_HEIGHT, Strips } from "../src/core/crop-search.ts";
import { DETAIL_STRIDE, DetailSampler } from "../src/core/detail.ts";
import { STRIDE } from "../src/core/types.ts";

const clip = { id:"take", name:"take.mp4", width:1280, height:720, fps:24, frameCount:4 };

function picture() {
  const rgba = new Uint8ClampedArray(1280 * 108 * 4);
  for (let y=0; y<108; y++) {
    for (let x=0; x<1280; x++) {
      const k = (y*1280+x)*4;
      rgba[k] = Math.floor(x/6);
      rgba[k+1] = 2*y;
      rgba[k+2] = 2*Math.abs(x%180-90);
      rgba[k+3] = 255;
    }
  }
  return rgba;
}

// Directly average subpixels without using prefix sums. A cell spans
// 404/16, (606 * 2/3)/16 or (1214 * 1/3)/16 sample columns for the three
// resolutions here. Units of 1/24 represent all boundaries exactly.
function expected(rgba: Uint8ClampedArray, start: number, span = 606) {
  const pixels = new Uint8Array(STRIDE);
  for (let cell=0; cell<144; cell++) {
    const left = start + (cell%16)*span;
    const top = Math.floor(cell/16)*12;
    const rgb = [0,0,0];
    for (let y=top; y<top+12; y++) {
      for (let u=left; u<left+span; u++) {
        const k = (y*1280 + Math.floor(u/24))*4;
        for (let c=0; c<3; c++) rgb[c] += rgba[k+c];
      }
    }
    for (let c=0; c<3; c++) pixels[cell*3+c] = Math.round(rgb[c]/(12*span));
  }
  return pixels;
}

test("crop coordinates stay in source pixels at both edges and between sample columns", () => {
  const rgba = picture();
  assert.equal(STRIP_HEIGHT,108);
  for (const [width,height,travel,scale,span] of [
    [1280,720,876,24,606], [1920,1080,1314,16,606], [3840,2160,2626,8,607],
  ]) {
    const strips = new Strips({width,height});
    assert.equal(strips.width,1280);
    assert.equal(strips.travel,travel);
    assert.throws(() => strips.read(rgba.subarray(4)),RangeError);
    strips.read(rgba);
    for (const x of [0,73,travel]) {
      const pixels = new Uint8Array(STRIDE);
      strips.project(x,pixels);
      assert.deepEqual(pixels,expected(rgba,x*scale,span));
    }
  }
});

test("each view keeps its own signed half-cell changes, including fractional edges", () => {
  const strips = new Strips(clip);
  const left = createView(clip,0), right = createView(clip,876);
  assert.notEqual(left.id,right.id);
  assert.equal(right.original,clip.id);
  assert.equal(right.cropX,876);
  const dark = new Uint8ClampedArray(1280*108*4);
  const bright = dark.slice();
  function stripe(x:number, y:number, height:number, grey:number) {
    for (let i=y; i<y+height; i++) {
      const k = (i*1280+x)*4;
      bright.fill(grey,k,k+3);
    }
  }
  stripe(25,0,6,50);       // 1/4 in the first cell, 3/4 in the second
  stripe(12,12,12,50);     // 5/8 in the left half, 3/8 in the right half
  stripe(0,24,12,150);     // saturates horizontal detail
  stripe(1279,102,6,50);   // last column, bottom half
  for (const [frame,rgba] of [dark,bright,bright,dark].entries()) {
    strips.read(rgba);
    for (const view of [left,right]) strips.project(view.cropX,view.pixels,frame,view);
  }
  const a = new Uint8Array(4*DETAIL_STRIDE).fill(0x77), b = a.slice();
  // Half-level steps about 7. The identical middle pictures have zero delta.
  a[DETAIL_STRIDE] = 0x86;
  a[DETAIL_STRIDE+1] = 0xaa;
  a[DETAIL_STRIDE+16] = 0x79;
  a[DETAIL_STRIDE+32] = 0x7e;
  b[2*DETAIL_STRIDE-1] = 0x33;
  a[3*DETAIL_STRIDE] = 0x68;
  a[3*DETAIL_STRIDE+1] = 0x44;
  a[3*DETAIL_STRIDE+16] = 0x75;
  a[3*DETAIL_STRIDE+32] = 0x70;
  b[4*DETAIL_STRIDE-1] = 0xbb;
  assert.deepEqual(left.detail,a);
  assert.deepEqual(right.detail,b);
  const colors = new Uint8Array(4*STRIDE);
  const frame = expected(bright,876*24);
  colors.set(frame,STRIDE);
  colors.set(frame,2*STRIDE);
  assert.deepEqual(right.pixels,colors);
});

test("an unscaled 192-column crop agrees with the ordinary detail sampler", () => {
  const small = { ...clip, width:608, height:342 };
  const strips = new Strips(small);
  assert.equal(strips.width,608);
  const view = createView(small,416);
  const sampler = new DetailSampler();
  const details = new Uint8Array(small.frameCount*DETAIL_STRIDE);
  const rgba = new Uint8ClampedArray(608*108*4);
  const crop = new Uint8ClampedArray(192*108*4);
  for (let t=0; t<small.frameCount; t++) {
    for (let y=0; y<108; y++) {
      for (let x=0; x<192; x++) {
        const k = (y*192+x)*4;
        const grey = 100 + ((x+3*t)%17) + ((y+t)%11);
        crop.fill(grey,k,k+3);
        crop[k+3] = 255;
      }
      rgba.set(crop.subarray(y*768,(y+1)*768),(y*608+416)*4);
    }
    sampler.sample(crop,details,t*DETAIL_STRIDE);
    strips.read(rgba);
    strips.project(416,view.pixels,t,view);
  }
  assert.deepEqual(view.detail,details);
});

function repeatedCrops(rgba: Uint8ClampedArray, cuts: number[]) {
  const frameCount = cuts.length*8;
  const pixels = new Uint8Array(frameCount*STRIDE);
  for (const [i,x] of cuts.entries()) {
    const frame = expected(rgba,x*24);
    for (let j=0; j<8; j++) pixels.set(frame,(i*8+j)*STRIDE);
  }
  return new CropSearch({ ...clip, width:360, height:640, frameCount, pixels });
}

test("one take can recur at different positions and votes do not leak into the next take", () => {
  const rgba = picture();
  const search = repeatedCrops(rgba,[77,0,413,77,876]);
  const strips = new Strips(clip);
  strips.read(rgba);
  search.sample(strips);
  strips.read(rgba.fill(255));
  search.sample(strips);
  const xs = search.positions(strips.travel);
  assert.equal(xs[0],77);
  assert.deepEqual(xs.sort((a,b) => a-b),[0,77,413,876]);
  search.reset();
  assert.deepEqual(search.positions(strips.travel),[]);
  search.sample(strips);
  assert.deepEqual(search.positions(strips.travel),[]);
});

test("many distinct crops of one take yield at most sixteen representative positions", () => {
  const rgba = picture();
  const cuts = Array.from({length:20}, (_,i) => 36*i+5);
  const search = repeatedCrops(rgba,cuts);
  const strips = new Strips(clip);
  strips.read(rgba);
  search.sample(strips);
  const xs = search.positions(strips.travel);
  assert.equal(xs.length,16);
  assert.equal(new Set(xs).size,16);
  assert.ok(xs.every(x => cuts.includes(x)));
});
