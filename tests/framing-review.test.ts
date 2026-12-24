import assert from "node:assert/strict";
import test from "node:test";
import { applyMotion, motionOffers } from "../src/core/motion-review.ts";
import type { MotionPick } from "../src/core/motion-search.ts";
import { saveSession } from "../src/core/session.ts";
import type { Edit, Segment } from "../src/core/types.ts";

function linked(cuts=[0,40]) {
  const reference={id:"ref",name:"cut.mp4",width:360,height:640,fps:24,frameCount:cuts.at(-1)!};
  const a={...reference,id:"a",name:"a.mp4",width:1280,height:720,frameCount:192};
  const sources=[a,{...a,id:"b",name:"b.mp4"}];
  const segments=cuts.slice(0,-1).map((start,i):Segment=>({
    start,end:cuts[i+1],status:"matched",
    match:{sourceId:"a",sourceStart:12+start,cropX:0,score:.95},
    alternatives:[{sourceId:"b",sourceStart:5+start,cropX:30,score:.7}]
  }));
  const edit:Edit={reference,sources,segments,portrait:true};
  const frames:(MotionPick|null)[]=Array.from({length:reference.frameCount},(_,i)=>
    ({sourceId:"a",sourceStart:12+i,x:200+i}));
  return {edit,frames};
}

test("framing can be selected independently between unresolved runs without joining linked shots",async ()=>{
  const {edit,frames}=linked([0,8,24,40,56,72]);
  for(const i of [0,1,4]) {
    edit.segments[i].status="ambiguous";
    edit.segments[i].match=null;
  }
  const before=structuredClone(edit);
  const offers=motionOffers(edit,frames);
  assert.deepEqual(offers.map(o=>[o.start,o.end,o.parts,!!o.framingOnly]),[
    [0,24,2,false],[24,40,1,true],[40,56,1,true],[56,72,1,false]
  ]);
  assert.strictEqual(applyMotion(edit,frames,new Set()),edit);
  const next=applyMotion(edit,frames,new Set([1]));
  const expected=structuredClone(before);
  expected.segments[2].match={sourceId:"a",sourceStart:36,manual:true,score:0,
    cropPath:Array.from({length:16},(_,i)=>224+i)};
  assert.deepEqual(next,expected);
  const files=[edit.reference,...edit.sources].map(c=>new File([c.id],c.name));
  assert.equal(JSON.parse(await saveSession(next,files,0)).version,4);

  const kept=applyMotion(edit,frames,new Set([1,0]),true);
  assert.deepEqual(kept.segments.map(s=>s.start),[0,8,24,40,56]);
  assert.deepEqual(kept.segments[1].match?.cropPath,frames.slice(8,24).map(p=>p!.x));
  assert.deepEqual(kept.segments.slice(2),expected.segments.slice(2));
  assert.deepEqual(edit,before);
});

test("linked shots require 16 frames and four pixels of travel even when the crop returns",()=>{
  const {edit,frames}=linked([0,15,31,47]);
  for(let i=0;i<16;i++) {
    const distance=Math.min(i,15-i);
    frames[15+i]!.x=200+Math.min(distance,3);
    frames[31+i]!.x=200+Math.min(distance,4);
  }
  assert.deepEqual(motionOffers(edit,frames).map(o=>[o.start,o.end]),[[31,47]]);
});

test("a single gap, wrong take, wrong frame or jump disqualifies the entire linked shot",()=>{
  const {edit,frames}=linked();
  const p=frames[20]!;
  for(const bad of [null,{...p,sourceId:"b"},{...p,sourceStart:p.sourceStart+1},{...p,x:420}]) {
    frames[20]=bad;
    assert.deepEqual(motionOffers(edit,frames),[]);
  }
});

test("only automatic links with fixed framing are eligible",()=>{
  const {edit,frames}=linked([0,20,40,60,80]);
  const [kept,manual,confirmed,unframed]=edit.segments;
  kept.status="kept";
  kept.match=null;
  manual.match={...manual.match!,manual:true,score:0};
  confirmed.match={sourceId:"a",sourceStart:52,manual:true,score:0,cropPath:Array(20).fill(60)};
  delete unframed.match!.cropX;
  assert.deepEqual(motionOffers(edit,frames),[]);
});
