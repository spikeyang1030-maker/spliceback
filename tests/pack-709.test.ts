import assert from "node:assert/strict";
import test from "node:test";
import { pack709 } from "../src/core/pack-709.ts";

test("the insert keeps black at video level 16 even with white and saturated red pixels", () => {
  const pixels = new Uint8ClampedArray([
    0,0,0,255, 255,255,255,255, 255,0,0,255, 255,0,0,255,
    255,0,0,255, 0,255,255,255, 255,0,0,255, 255,0,0,255,
  ]);
  const frame = pack709(pixels,4,2,8);
  assert.deepEqual(Array.from(frame),[
    16,16,16,235,63,63,16,16,
    16,16,63,188,63,63,16,16,
    128,128,102,128,
    128,128,240,128,
  ]);
});

test("chroma and luma rows share the same centered edges", () => {
  const pixels = new Uint8ClampedArray(2*4*4);
  for (let p=0;p<4;p++) pixels.set([0,0,255,255],(p+4)*4);
  assert.deepEqual(Array.from(pack709(pixels,2,4,6)),[
    16,16,16,16,16,16,
    16,16,16,16,16,16,
    16,16,32,32,16,16,
    16,16,32,32,16,16,
    128,128,128,128,240,128,
    128,128,128,128,118,128,
  ]);
  assert.deepEqual(Array.from(pack709(pixels,2,4,2)),[
    16,16,16,16,32,32,32,32,128,240,128,118,
  ]);
  assert.throws(()=>pack709(pixels,2,4,4), /RENDER_SIZE/);
  assert.throws(()=>pack709(pixels,4,4,8), /RENDER_SIZE/);
});
