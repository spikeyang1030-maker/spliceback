import assert from "node:assert/strict";
import { test } from "node:test";
import { DETAIL_STRIDE as cells } from "../src/core/detail.ts";
import { resolveTiming, type Reviewed } from "../src/core/refine.ts";
import type { Track } from "../src/core/types.ts";

let state = 17;
function signatures(n:number) {
  return Uint8Array.from({length:cells*n},() => {
    state = (Math.imul(1664525,state)+1013904223) >>> 0;
    return ((state>>>20)%15) | (((state>>>10)%15)<<4);
  });
}

const src: Track = { id:"a", name:"a.mp4", width:640, height:360, fps:24, frameCount:100,
  pixels:new Uint8Array(0), detail:signatures(100) };
const ref: Track = { ...src,id:"r",name:"out.mp4",width:426,height:240,frameCount:40,
  detail:src.detail!.slice(20*cells,60*cells) };
const fit = (sourceStart:number, sourceId="a") => ({sourceStart,sourceId,score:.97});
const ties = [fit(21),fit(20),fit(19)];
const candidate: Reviewed = { start:0,end:32,status:"ambiguous",match:null,
  alternatives:ties,competitors:ties,staticFit:false };
function result(shot:Reviewed, track=ref){
  const [resolved] = resolveTiming([shot],track,[src]);
  assert.ok(!("staticFit" in resolved) && !("competitors" in resolved));
  return resolved;
}

test("detail can refine the RGB ranking among near offsets of one source", () => {
  const resolved = result(candidate);
  assert.equal(resolved.status,"matched");
  assert.deepEqual(resolved.match,fit(20));
  assert.deepEqual(resolved.alternatives,[fit(21),fit(19)]);
  assert.equal(candidate.status,"ambiguous");
});
test("a re-encode at the original size can also favour the wrong RGB in point", () => {
  assert.deepEqual(result(candidate,{...ref,width:640,height:360}).match,fit(20));
});
test("never promote stills, duplicate files or absent detail", () => {
  assert.equal(result({...candidate,staticFit:true}).match,null);
  assert.equal(result({...candidate,competitors:[...ties,fit(20,"duplicate")]}).match,null);
  assert.equal(result(candidate,{...ref,detail:undefined}).match,null);
});
test("an adjacent jump can invalidate the boundary even with very strong internal agreement", () => {
  const neighbor: Reviewed = {start:32,end:40,status:"matched",match:fit(53),alternatives:[]};
  assert.equal(resolveTiming([candidate,neighbor],ref,[src])[0].match,null);
  const hidden = {...neighbor,status:"ambiguous" as const,match:null,competitors:[fit(0),fit(1),fit(2),fit(3),fit(53)]};
  assert.equal(resolveTiming([candidate,hidden],ref,[src])[0].match,null);
  const unrelated = {...neighbor,match:fit(4)};
  assert.deepEqual(resolveTiming([candidate,unrelated],ref,[src])[0].match,fit(20));
});
