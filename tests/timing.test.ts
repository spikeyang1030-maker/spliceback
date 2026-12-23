import assert from "node:assert/strict";
import { test } from "node:test";
import { frameRates, sharedRate, clock, validateEdit } from "../src/core/timing.ts";
import { assign, splitAt } from "../src/core/review.ts";
import type { Edit } from "../src/core/types.ts";

const frameRate = (times: number[]) => frameRates(times)[0];
test("integer and NTSC frame rates survive millisecond timestamp quantization", () => {
  for (const fps of [24,25,30,50,60,120,24000/1001,30000/1001,60000/1001,120000/1001]) {
    const timestamps = Array.from({length: 3000}, (_,i)=>Math.round(i*1000/fps)/1000);
    assert.equal(frameRate(timestamps), fps);
  }
  assert.equal(clock(30*3600 + 37,30000/1001),"01:00:01:07");
});

test("a short WebM uses all timestamps and can borrow disambiguation from another take", () => {
  const grid = (fps:number,n:number)=>frameRates(Array.from({length:n}, (_,i)=>Math.round(i*1000/fps)/1000));
  for (const [fps, count] of [[24,17],[30,21],[60,41],[120,5],[24000/1001,5]]) {
    assert.equal(sharedRate([grid(fps,count),grid(fps,1000)]),fps);
  }
  assert.throws(()=>sharedRate([grid(24,500),grid(24000/1001,500)]), /MIXED/);
});

test("reject dropped frames, non-zero origins, duplicate timestamps and invalid rates", () => {
  assert.throws(()=>frameRate([0,.04]), /SHORT/);
  assert.throws(()=>frameRate([1,1.04,1.08]), /START/);
  assert.throws(()=>frameRate([0,.04,.04,.12]), /VFR/);
  assert.throws(()=>frameRate([0,.005,.01]), /RATE/);
  assert.throws(()=>frameRate(Array.from({length:500},(_,i)=>(i+Number(i>=200))/24)), /VFR/);
});

function example(): Edit {
  const reference = {id:"r",name:"cut.mp4",width:640,height:360,frameCount:20,fps:24};
  return {
    reference, sources:[{...reference,id:"s",name:"take.mp4",frameCount:80}],
    segments:[{start:0,end:20,status:"matched",
      match:{sourceId:"s",sourceStart:2,score:1},
      alternatives:[{sourceId:"s",sourceStart:55,score:.85}]}],
  };
}
test("split keeps both ends and every suggestion in sync, with independent undo state", () => {
  const edit = example();
  const updated = splitAt(edit,0,19);
  assert.deepEqual(updated.segments.map(s=>[s.start,s.end,s.match?.sourceStart,s.alternatives[0].sourceStart]),
    [[0,19,2,55],[19,20,21,74]]);
  const unlinked = assign(updated,1,null);
  assert.equal(unlinked.segments[1].status,"kept");
  assert.equal(unlinked.segments[1].alternatives.length,2);
  const restored = assign(unlinked,1,unlinked.segments[1].alternatives[0]);
  assert.deepEqual(restored,updated);
  assert.deepEqual(edit, example());
});
test("keeping a manual trim preserves its in point and alternatives across splits", () => {
  const manual = assign(example(),0,{sourceId:"s",sourceStart:7,score:0,manual:true});
  const kept = assign(manual,0,null);
  assert.equal(assign(kept,0,null),kept);
  const split = splitAt(kept,0,5);
  assert.deepEqual(split.segments.map(s=>[s.status,s.match,s.alternatives.map(a=>a.sourceStart)]),
    [["kept",null,[7,2,55]],["kept",null,[12,7,60]]]);
  const relinked = assign(split,1,split.segments[1].alternatives[0]);
  assert.deepEqual(relinked.segments[1],splitAt(manual,0,5).segments[1]);
  assert.equal(relinked.segments[0].status,"kept");
});
test("reject invalid cuts and source placements at the point of editing", () => {
  const edit = example();
  for (const frame of [0,.25,20,21]) assert.throws(()=>splitAt(edit,0,frame));
  for (const sourceStart of [-1,61,0.1]) {
    assert.throws(()=>assign(edit,0,{sourceId:"s",sourceStart,score:0,manual:true}));
  }
  edit.sources[0].fps = 25;
  assert.throws(()=>validateEdit(edit), /MIXED/);
  edit.sources[0].fps = 24;
  edit.sources[0].name = "CUT.MP4";
  assert.throws(()=>validateEdit(edit), /DUPLICATE/);
});
