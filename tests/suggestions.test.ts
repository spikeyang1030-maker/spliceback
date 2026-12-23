import { test } from "node:test";
import assert from "node:assert/strict";
import { DETAIL_STRIDE as D, motionSuggestions } from "../src/core/detail.ts";
import { matchTimeline } from "../src/core/match.ts";
import { STRIDE, type Track } from "../src/core/types.ts";
import { validateEdit } from "../src/core/timing.ts";

// Within-cell motion changes the two halves but leaves the RGB mean fixed.
function fixture() {
  let state = 17173;
  const component = () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return (state >>> 16) % 15;
  };
  const src: Track = {
    id:"cam", name:"cam.mp4", frameCount:24, width:640, height:360, fps:24,
    pixels:Uint8Array.from({length:24 * STRIDE}, (_,i) => (i % STRIDE) % 253),
    detail:Uint8Array.from({length:24 * D}, () => component() | (component() << 4)),
  };
  const ref: Track = {...src, id:"edit", name:"out.mp4", frameCount:12,
    pixels:src.pixels.slice(0,12 * STRIDE), detail:src.detail!.slice(11 * D,23 * D)};
  return {src,ref};
}

test("motion finds an unlisted in-point while preserving review and every RGB choice", () => {
  const {src,ref} = fixture();
  const [before] = matchTimeline({...ref,detail:undefined},[src]);
  assert.equal(before.alternatives.length,4);
  assert.equal(before.alternatives.some(c => c.sourceStart === 11),false);
  const [after] = matchTimeline(ref,[src]);
  assert.equal(after.status,"ambiguous");
  assert.equal(after.match,null);
  assert.deepEqual(after.alternatives[0],{sourceId:"cam",sourceStart:11,score:1});
  for (const c of before.alternatives) assert.ok(after.alternatives.some(a => a.sourceStart === c.sourceStart));
  assert.ok(after.alternatives.length <= 8);
  validateEdit({reference:ref, sources:[src], segments:[after]});
});

test("a temporal peak cannot introduce an RGB mismatch or overwrite a cross-file tie", () => {
  const {src,ref} = fixture();
  const copy = {...src,id:"b",name:"b.mp4"};
  // Two shorter identical files avoid overflowing the tied-neighbor shortlist.
  const twins = [src,copy].map(s => ({...s,frameCount:12,pixels:s.pixels.slice(0,12*STRIDE),
    detail:s.detail!.slice(0,12*D)}));
  twins[1].detail.set(ref.detail!);
  const duplicate = matchTimeline(ref,twins);
  assert.equal(duplicate[0].status,"ambiguous");
  assert.deepEqual(duplicate[0].alternatives.map(c => c.sourceId).sort(),["b","cam"]);
  assert.deepEqual(duplicate, matchTimeline({...ref,detail:undefined},twins));
  src.pixels.fill(40,22*STRIDE,23*STRIDE);
  const [shot] = matchTimeline(ref,[src]);
  assert.equal(shot.status,"ambiguous");
  assert.equal(shot.alternatives.some(c => c.sourceStart === 11),false);
});

test("respect the search budget, retaining distant candidates and ignoring the first delta", () => {
  const {src,ref} = fixture();
  ref.detail!.fill(0x77,0,D);
  const rank = (positions:number[],span:number) =>
    motionSuggestions(ref.detail!,src.detail!,0,12,positions,span);
  assert.equal(rank([0],4).includes(11),false);
  assert.equal(rank([0,11],4)[0],11);
  assert.equal(rank([12],4)[0],11);
  assert.deepEqual(motionSuggestions(ref.detail!,src.detail!,0,5,[11],100),[]);
  ref.detail!.fill(0x77);
  assert.deepEqual(rank([11],100),[]);
});
