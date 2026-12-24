import assert from "node:assert/strict";
import test from "node:test";
import { applyMotion, motionOffers } from "../src/core/motion-review.ts";
import type { MotionPick } from "../src/core/motion-search.ts";
import type { Edit, Segment } from "../src/core/types.ts";
import { validateEdit } from "../src/core/timing.ts";

function example() {
  const reference={id:"ref",name:"cut.mp4",width:360,height:640,fps:24,frameCount:120};
  const sources=[{...reference,id:"s1",name:"camera.mp4",width:1280,height:720,frameCount:192}];
  const starts=[0,6,29,40,64,70,96,115];
  const segments=starts.map((start,i):Segment=>({
    start,end:starts[i+1]??120,status:"ambiguous",match:null,
    alternatives:[{sourceId:"s1",sourceStart:5+start,cropX:30,score:.7}]
  }));
  const edit:Edit={reference,sources,segments,portrait:true};
  const frames:(MotionPick|null)[]=Array.from({length:120},(_,i)=>({sourceId:"s1",sourceStart:12+i,x:200+i}));
  return {edit,frames};
}

test("tracking cannot replace an existing link or a choice to use the finished cut",()=>{
  const {edit,frames}=example();
  const fixed=edit.segments[3],kept=edit.segments[5];
  fixed.status="matched";
  fixed.match=fixed.alternatives.pop()!;
  kept.status="kept";
  const before=structuredClone(edit);
  const offers=motionOffers(edit,frames);
  assert.deepEqual(offers.map(o=>[o.start,o.end,o.parts]),[[0,40,3],[96,120,2]]);
  const next=applyMotion(edit,frames,new Set([1]));
  assert.deepEqual(edit,before);
  assert.strictEqual(next.segments[3],fixed);
  assert.strictEqual(next.segments[5],kept);
  assert.strictEqual(next.segments[0],edit.segments[0]);
  const added=next.segments.at(-1)!;
  assert.equal(added.start,96);
  assert.deepEqual(added.match,{sourceId:"s1",sourceStart:108,score:0,manual:true,
    cropPath:Array.from({length:24},(_,i)=>296+i)});
  assert.deepEqual(added.alternatives,[]);
  assert.strictEqual(applyMotion(edit,frames,new Set()),edit);
  assert.throws(()=>applyMotion(edit,frames,new Set([0,2])),/DATA/);
});

test("out-of-order selections can meet inside a shot and leave holes without shifting the edit",()=>{
  const {edit,frames}=example();
  frames.fill(null,0,9);
  frames.fill(null,79,98);
  for (let i=46;i<79;i++) frames[i]!.sourceStart+=8;
  assert.deepEqual(motionOffers(edit,frames).map(o=>[o.start,o.end]),[[9,46],[46,79],[98,120]]);
  const result=applyMotion(edit,frames,new Set([1,0]));
  assert.deepEqual(result.segments.map(s=>[s.start,s.end,s.match?.sourceStart??null]),
    [[0,6,null],[6,9,null],[9,46,21],[46,79,66],[79,96,null],[96,115,null],[115,120,null]]);
  assert.equal(result.segments[4].alternatives[0].sourceStart,84);
  assert.equal(result.segments[2].match?.cropPath?.at(-1),245);
  assert.equal(result.segments[3].match?.cropPath?.[0],246);
  validateEdit(result);
});

test("keeping cuts preserves old hints and slices each path even at sub-16-frame boundaries",()=>{
  const {edit,frames}=example();
  frames.fill(null,0,2);
  frames.fill(null,116);
  const result=applyMotion(edit,frames,new Set([0]),true);
  assert.deepEqual(result.segments.map(s=>s.start),[0,2,6,29,40,64,70,96,115,116]);
  for(const s of result.segments){
    assert.equal(s.alternatives[0].sourceStart,5+s.start);
    if(s.start<2||s.start>=116)assert.equal(s.match,null);
    else{
      assert.equal(s.match?.sourceStart,12+s.start);
      assert.deepEqual(s.match?.cropPath,Array.from({length:s.end-s.start},(_,i)=>200+s.start+i));
    }
  }
  validateEdit(result);
});

test("a malformed or stale tracking response is rejected before any edit",()=>{
  const {edit,frames}=example();
  assert.throws(()=>motionOffers(edit,frames.slice(1)),/DATA/);
  assert.throws(()=>motionOffers({...edit,portrait:undefined},frames),/DATA/);
  for(const patch of [{x:-1},{x:877},{x:1.1},{sourceStart:192},{sourceStart:NaN},{sourceId:"unknown"}]){
    const changed=frames.slice();
    changed[44]={...frames[44]!,...patch};
    assert.throws(()=>applyMotion(edit,changed,new Set([0])),/DATA/);
  }
});

test("confirmed paths separated by a jump stay two offers even with consecutive source frames",()=>{
  const {edit,frames}=example();
  for(let i=48;i<frames.length;i++) frames[i]!.x+=222;
  const offers=motionOffers(edit,frames);
  assert.deepEqual(offers.map(o=>[o.start,o.end]),[[0,48],[48,120]]);
  const next=applyMotion(edit,frames,new Set([0,1]));
  assert.deepEqual(next.segments.map(s=>s.start),[0,48]);
  assert.equal(next.segments[1].match?.cropPath?.[0],470);
});

test("1080p offers measure the edge and jumps in source coordinates",()=>{
  const {edit,frames}=example();
  edit.sources[0]={...edit.sources[0],width:1920,height:1080};
  for(const [i,pick] of frames.entries()) pick!.x=i<40 ? 1314 : i<80 ? 1239 : 1163;
  assert.deepEqual(motionOffers(edit,frames).map(o=>[o.start,o.end]),[[0,80],[80,120]]);
  validateEdit(applyMotion(edit,frames,new Set([0,1])));
  frames[0]!.x=1315;
  assert.throws(()=>motionOffers(edit,frames),/DATA/);
});
