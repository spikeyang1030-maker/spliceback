import { test } from "node:test";
import assert from "node:assert/strict";
import { DETAIL_STRIDE as cells, DetailSampler, refineTiming } from "../src/core/detail.ts";

function image(value: (x: number, y: number) => number) {
  const rgba = new Uint8ClampedArray(192 * 108 * 4);
  for (let i = 0; i < 192 * 108; i++) {
    const grey = value(i % 192, Math.floor(i / 192));
    rgba.set([grey, grey, grey, 255], i * 4);
  }
  return rgba;
}

test("the sampler tracks two changes per cell across page boundaries", () => {
  const sampler = new DetailSampler();
  const first = new Uint8Array(cells);
  sampler.sample(image(() => 90), first, 0);
  assert.ok(first.every(x => x === 0x77));
  // A global brightness shift cancels. Opposite changes within the cell
  // also cancel in the RGB thumbnail but survive in the detail signature.
  const frame = image((x, y) => {
    if (x >= 180 && y >= 96) return x < 186 ? 40 : 200;
    if (x < 12 || x >= 24 || y < 12 || y >= 24) return 120;
    return 120 + (x < 18 ? 1 : -1) + (y < 18 ? -1 : 1);
  });
  const page = new Uint8Array(cells * 2 + 2).fill(255);
  sampler.sample(frame, page, 1);
  sampler.sample(frame, page, 1 + cells);
  const expected = new Uint8Array(page.length).fill(0x77);
  expected[0] = expected[page.length - 1] = 255;
  expected[1 + 17] = 0x3b;
  expected[cells] = 0x70;
  assert.deepEqual(page, expected);
  assert.throws(() => sampler.sample(frame, first, 1), RangeError);
  assert.throws(() => sampler.sample(frame.subarray(4), first, 0), RangeError);
});

test("red, green and blue changes contribute different luma values", () => {
  const rgba = image(() => 0);
  const sampler = new DetailSampler();
  const page = new Uint8Array(cells);
  sampler.sample(rgba, page, 0);
  for (let y = 0; y < 12; y++) {
    for (let x = 0; x < 6; x++) {
      for (let c = 0; c < 3; c++) rgba[(y * 192 + c * 12 + x) * 4 + c] = 5;
    }
  }
  sampler.sample(rgba, page, 0);
  assert.deepEqual([...page.slice(0, 3)], [0x7b, 0x7d, 0x79]);
});

function signatures(count: number) {
  let state = 517;
  const component = () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return (state >>> 16) % 15;
  };
  return Uint8Array.from({ length: count * cells }, () => component() | (component() << 4));
}

const source = signatures(120);
const take = (start: number, count: number) => source.slice(start * cells, (start + count) * cells);

test("resolve an adjacent timing tie, ignoring the first delta and a noisy strip", () => {
  const ref = new Uint8Array(62 * cells);
  ref.set(take(25, 54), 5 * cells);
  ref.fill(0xee, 5 * cells, 6 * cells);
  for (let t = 6; t < 59; t++) ref.fill(0x77, (t + 1) * cells - 32, (t + 1) * cells);
  assert.equal(refineTiming(ref, source, 5, 59, [24, 25, 26]), 25);
  assert.equal(refineTiming(take(0, 16), source, 0, 16, [1, 0]), 0);
  assert.equal(refineTiming(take(104, 16), source, 0, 16, [103, 104]), 104);
});

test("a strong nearby lag can veto a false tie but cannot introduce a new candidate", () => {
  const ref = take(25, 54);
  assert.equal(refineTiming(ref, source, 0, 54, [24, 26]), null);
  assert.equal(refineTiming(ref, source, 0, 54, [25, 25]), null);
  assert.equal(refineTiming(ref, source, 0, 24, [25, 0]), null);
  assert.equal(refineTiming(ref, source, 0, 54, [25, 67]), null);
  assert.equal(refineTiming(ref, source, 0, 15, [24, 25]), null);
  assert.equal(refineTiming(ref, source, 0, 55, [24, 25]), null);
});

test("stay uncertain on motionless frames and repeated motion", () => {
  const still = new Uint8Array(60 * cells).fill(0x77);
  assert.equal(refineTiming(still, still, 0, 30, [4, 5]), null);
  const repeat = Uint8Array.from(still, (_, i) => source[i % (4 * cells)]);
  assert.equal(refineTiming(repeat, repeat, 0, 30, [4, 5]), null);
});

test("a second cycle outside the local search can veto an otherwise unique peak", () => {
  const ref = take(10, 24);
  const copy = source.slice();
  copy.set(ref, 50 * cells);
  assert.equal(refineTiming(ref, source, 0, 24, [10, 11]), 10);
  assert.equal(refineTiming(ref, copy, 0, 24, [10, 11]), null);
  assert.equal(refineTiming(ref, copy, 0, 24, [50, 49]), null);
  // Equal-looking RGB candidates a cycle apart are never a local tie.
  assert.equal(refineTiming(ref, source, 0, 24, [10, 31]), null);
});

test("a short conflicting run overrides the strong whole-shot score", () => {
  const ref = take(20, 70);
  ref.set(take(20 + 35 + 5, 10), 35 * cells);
  assert.equal(refineTiming(ref, source, 0, 70, [20, 21]), null);
  // The rival lag starts before the file. It is valid over this window only.
  const boundary = take(0, 70);
  boundary.set(take(35 - 3, 10), 35 * cells);
  assert.equal(refineTiming(boundary, source, 0, 70, [0, 1]), null);
});
