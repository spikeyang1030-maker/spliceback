import assert from "node:assert/strict";
import test from "node:test";
import { findJoins, joinGroups } from "../src/core/continuity.ts";
import { DETAIL_STRIDE as D } from "../src/core/detail.ts";
import { STRIDE, type Segment, type Track } from "../src/core/types.ts";

const take = (sourceStart: number) => ({ sourceId: "cam", sourceStart, score: 1 });
function shot(start: number, end: number): Segment {
  return { start, end, status: "ambiguous", match: null, alternatives: [take(start), take(start + 1)] };
}

// Identical textured thumbnails at every time. Only the within-cell motion
// distinguishes the true offset (+9) from the two listed RGB placements.
function fixture(frameCount = 128) {
  let state = 517;
  const component = () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return (state >>> 16) % 15;
  };
  const src: Track = {
    id: "cam", name: "cam.mp4", frameCount, width: 640, height: 360, fps: 24,
    pixels: Uint8Array.from({ length: frameCount * STRIDE }, (_, i) => (i % STRIDE) % 241),
    detail: Uint8Array.from({ length: frameCount * D }, () => component() | (component() << 4)),
  };
  const ref: Track = {
    ...src, id: "edit", name: "out.mp4", frameCount: 84,
    pixels: src.pixels.slice(9 * STRIDE, 93 * STRIDE), detail: src.detail!.slice(9 * D, 93 * D),
  };
  return { src, ref, parts: [shot(4, 15), shot(15, 20)] };
}

test("a continuous run yields one absolute in-point and preserves the original review objects", () => {
  const { src, ref, parts } = fixture();
  ref.detail!.fill(0x77, 4 * D, 5 * D); // The incoming change belongs to the previous cut.
  const before = structuredClone(parts);
  const joins = findJoins(parts, ref, [src]);
  assert.deepEqual(joins, [{ parts: before, match: take(13) }]);
  assert.deepEqual(parts, before);
  parts.forEach((part, i) => assert.equal(joins[0].parts[i], part));
});

test("a five-frame tail from a different offset vetoes the stronger first shot", () => {
  const { src, ref, parts } = fixture();
  ref.detail!.set(src.detail!.subarray(25 * D, 30 * D), 15 * D);
  assert.deepEqual(findJoins(parts, ref, [src]), []);
});

test("a hidden skip within a long shot vetoes otherwise consistent fragment peaks", () => {
  const { src, ref } = fixture();
  const parts = [shot(4, 44), shot(44, 84)];
  assert.equal(findJoins(parts, ref, [src]).length, 1);
  // The last ten changes are three frames ahead. Both shot averages still favour +9.
  ref.detail!.set(src.detail!.subarray(86 * D, 96 * D), 74 * D);
  assert.deepEqual(findJoins(parts, ref, [src]), []);
});

test("a motionless fragment cannot borrow evidence from its neighbour", () => {
  const { src, ref, parts } = fixture();
  ref.detail!.fill(0x77, 15 * D, 20 * D);
  assert.deepEqual(findJoins(parts, ref, [src]), []);
});

test("a listed near-repeat beyond the search band competes across the entire run", () => {
  const { src, ref } = fixture(1100);
  const parts = [shot(0, 24), shot(24, 48)];
  for (const part of parts) part.alternatives[1] = take(1050 + part.start);
  ref.detail!.set(src.detail!.subarray(0, 48 * D));
  assert.equal(findJoins(parts, ref, [src]).length, 1);
  src.detail!.set(ref.detail!.subarray(0, 48 * D), 1050 * D);
  // Each fragment alone still prefers the original over this near-perfect copy.
  for (const t of [1051, 1075]) src.detail![t * D] = src.detail![t * D] ? 0 : 0xee;
  assert.deepEqual(findJoins(parts, ref, [src]), []);
  parts[0].alternatives.pop(); // Only the later part lists the distant rival.
  assert.deepEqual(findJoins(parts, ref, [src]), []);
});

test("a close whole-run rival vetoes even when both fragments have unique winners", () => {
  const { src, ref, parts } = fixture();
  src.detail!.set(ref.detail!.subarray(4 * D, 20 * D), 60 * D);
  for (const t of [61, 72]) src.detail!.fill(0x77, t * D, t * D + 12);
  assert.deepEqual(findJoins(parts, ref, [src]), []);
});

test("one RGB mismatch at the cut vetoes a perfect motion match", () => {
  const { src, ref, parts } = fixture();
  src.pixels.fill(0, 24 * STRIDE, 25 * STRIDE);
  assert.deepEqual(findJoins(parts, ref, [src]), []);
});

test("score RGB over the full run, including the last frame of the take", () => {
  const { src, ref } = fixture(93);
  const parts = [shot(4, 44), shot(44, 84)];
  // Only the second half differs. Its six-level shift gives a mean loss of three.
  for (let i = 44 * STRIDE; i < ref.pixels.length; i++) ref.pixels[i] += 6;
  assert.deepEqual(findJoins(parts, ref, [src]), [{ parts, match: { ...take(13), score: 1 - 3 / 32 } }]);
  // A sustained nine-level shift passes each frame's limit but fails the average.
  ref.pixels.set(src.pixels.subarray(9 * STRIDE).map(x => x + 9));
  assert.deepEqual(findJoins(parts, ref, [src]), []);
});

test("group only entire contiguous runs with enough evidence in every part", () => {
  const a = shot(4, 15), b = shot(15, 20), c = shot(20, 26);
  assert.deepEqual(joinGroups([a, b, c]), [[a, b, c]]);
  for (const invalid of [
    [shot(0, 16)], [shot(0, 10), shot(10, 15)], [a, b, shot(20, 24)],
    [a, shot(16, 22)], [a, shot(14, 20)], [shot(-1, 15), b], [shot(.5, 15), b],
  ]) assert.deepEqual(joinGroups(invalid), []);
});

test("never extract a pair next to conflicting evidence about the same take", () => {
  const { parts } = fixture();
  const next = shot(20, 28);
  for (const peer of [
    { ...next, status: "matched" as const, match: take(20) },
    { ...next, alternatives: [take(20), { ...take(21), manual: true }] },
    { ...next, alternatives: [take(20), { ...take(21), sourceId: "other" }] },
  ]) assert.deepEqual(joinGroups([...parts, peer]), []);
  const previous: Segment = { ...shot(0, 4), status: "matched", match: take(0), alternatives: [] };
  assert.deepEqual(joinGroups([previous, ...parts]), []);
  assert.deepEqual(joinGroups([{ ...previous, status: "kept", match: null }, ...parts]), [parts]);
  assert.deepEqual(joinGroups([parts[0], { ...parts[1], match: take(15) }]), []);
});

test("missing or malformed samples and out-of-range alternatives cannot authorize a join", () => {
  const { src, ref, parts } = fixture();
  const invalid = (track: Track) => [
    { ...track, detail: undefined }, { ...track, detail: track.detail!.slice(0, -1) },
    { ...track, pixels: track.pixels.slice(0, -1) }, { ...track, frameCount: track.frameCount - 1 },
  ];
  assert.deepEqual(findJoins(parts, ref, []), []);
  assert.deepEqual(findJoins([shot(4, 44), shot(44, 85)], ref, [src]), []);
  for (const bad of invalid(src)) assert.deepEqual(findJoins(parts, ref, [bad]), []);
  for (const bad of invalid(ref)) assert.deepEqual(findJoins(parts, bad, [src]), []);
  for (const start of [-1, .5, src.frameCount - 4]) {
    parts[1].alternatives[1] = take(start);
    assert.deepEqual(findJoins(parts, ref, [src]), []);
  }
});
