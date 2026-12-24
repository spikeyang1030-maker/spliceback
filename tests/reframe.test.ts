import test from "node:test";
import assert from "node:assert/strict";
import { panPath, reframe } from "../src/core/reframe.ts";
import type { Edit } from "../src/core/types.ts";

function fixture(): Edit {
  const reference = {id:"ref",name:"finished.mp4",frameCount:8,fps:24,width:360,height:640};
  return {portrait:true,reference,sources:[
    {...reference,id:"s",name:"original.mp4",width:1280,height:720,frameCount:100}
  ],segments:[
    {start:0,end:3,status:"matched",match:{sourceId:"s",sourceStart:50,score:.94,cropX:22},alternatives:[]},
    {start:3,end:8,status:"matched",match:{sourceId:"s",sourceStart:53,score:0,manual:true,
      cropPath:[70,72,74,75,78]},alternatives:[]},
  ]};
}

test("a single key holds still, multiple keys interpolate and hold at the edges",()=>{
  assert.deepEqual(panPath(new Map([[0,0]]),1,876),[0]);
  assert.deepEqual(panPath(new Map([[1,876]]),3,876),[876,876,876]);
  const keys = new Map([[5,0],[1,10],[3,13]]);
  assert.deepEqual(panPath(keys,7,876),[10,10,12,13,7,0,0]);
  keys.set(3,6);
  assert.deepEqual(panPath(keys,7,876),[10,10,8,6,3,0,0]);
});

test("a new pan never modifies the recovered track or crosses a cut in a continuous take",()=>{
  const edit = fixture();
  const keys = new Map([[0,876],[4,0]]);
  const draft = reframe(edit,new Map([[1,keys]]));
  keys.clear();
  assert.deepEqual(edit,fixture());
  assert.equal(draft.segments[0],edit.segments[0]);
  assert.deepEqual(draft.segments[1].match,{sourceId:"s",sourceStart:53,manual:true,score:0,
    cropPath:[876,657,438,219,0]});
  assert.deepEqual(reframe(edit,new Map()),fixture());
  const both = reframe(edit,new Map([[1,new Map([[2,81]])],[0,new Map([[0,2]])]]));
  assert.deepEqual(both.segments.map(s=>s.match?.cropPath),[[2,2,2],[81,81,81,81,81]]);
  assert.equal(both.segments[0].match?.cropX,undefined);
});

test("only integer keys within a linked shot and source picture are usable",()=>{
  for (const [i,x] of [[-1,0],[3,40],[1.5,20],[1,NaN],[1,-1],[0,877],[2,4.1]]) {
    assert.throws(()=>reframe(fixture(),new Map([[0,new Map([[i,x]])]])),/DATA/);
  }
  assert.throws(()=>reframe(fixture(),new Map([[0,new Map()]])),/DATA/);
  const edit=fixture();
  edit.segments[1]={...edit.segments[1],status:"missing",match:null};
  for (const index of [1,2,-1,NaN]) {
    assert.throws(()=>reframe(edit,new Map([[index,new Map([[2,0]])]])),/DATA/);
  }
});
