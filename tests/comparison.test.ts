import assert from "node:assert/strict";
import test from "node:test";
import { comparisonPlan } from "../src/core/comparison.ts";
import type { Edit } from "../src/core/types.ts";

function fixture(): Edit {
  const reference = {id:"ref",name:"edit.mp4",frameCount:6,fps:24,width:360,height:640};
  const fixed = {sourceId:"s",sourceStart:2,score:.9,cropX:876};
  const moving = {sourceId:"s",sourceStart:5,score:0,manual:true,cropPath:[0,43,876]};
  return {portrait:true,reference,sources:[
    {...reference,id:"s",name:"take.mp4",width:1280,height:720,frameCount:12}
  ],segments:[
    {start:0,end:3,status:"matched",match:fixed,alternatives:[]},
    {start:3,end:6,status:"matched",match:moving,alternatives:[]},
  ]};
}

test("a selected shot gets its own frame grid and only its own crop positions",()=>{
  const edit=fixture();
  const single=comparisonPlan(edit,1)!;
  assert.equal(single.start,3);
  assert.equal(single.frameCount,3);
  assert.deepEqual(single.cuts,[0]);
  assert.deepEqual(single.offsets,[0,22,438]);
  assert.deepEqual(single.segments,[edit.segments[1]]);
  const full=comparisonPlan(edit,null)!;
  assert.deepEqual(full.cuts,[0,3]);
  assert.deepEqual(full.offsets,[438,438,438,0,22,438]);
  assert.deepEqual(edit,fixture());
});

test("no missing or unconfirmed footage, even with a strong alternative",()=>{
  for (const status of ["missing","ambiguous","kept"] as const) {
    const edit=fixture(), s=edit.segments[0];
    s.status=status;
    s.alternatives=[s.match!];
    s.match=null;
    assert.equal(comparisonPlan(edit,0),null);
    assert.equal(comparisonPlan(edit,null),null);
    assert.equal(comparisonPlan(edit,1)?.frameCount,3);
  }
});

test("an invalid index, crop or shape never expands the selected interval",()=>{
  for (const i of [-1, 2, NaN, .5, undefined as unknown as number]) {
    assert.equal(comparisonPlan(fixture(),i), null);
  }
  for (const x of [-1,877,NaN,3.5,undefined]) {
    const edit=fixture();
    edit.segments[0].match!.cropX=x;
    assert.equal(comparisonPlan(edit,0),null);
  }
  const edit=fixture();
  edit.sources[0].width=960;
  assert.equal(comparisonPlan(edit,0),null);
  assert.equal(comparisonPlan({...fixture(),portrait:undefined},1),null);
});

test("a short selection in a long edit retains the exact fractional rate",()=>{
  const edit=fixture();
  edit.reference.fps=edit.sources[0].fps=30000/1001;
  const [first,second]=edit.segments;
  edit.sources[0].frameCount=1200;
  edit.reference.frameCount=second.end=900;
  first.end=second.start=897;
  assert.equal(comparisonPlan(edit,null),null);
  assert.equal(comparisonPlan(edit,1)?.fps,30000/1001);
  first.end=second.start=896;
  edit.reference.frameCount=second.end=899;
  assert.equal(comparisonPlan(edit,null)?.offsets.length,899);
});

test("UHD comparison rounds only the preview box, leaving the native crop intact",()=>{
  const edit=fixture();
  Object.assign(edit.sources[0],{width:3840,height:2160});
  edit.segments[0].match!.cropX=2626;
  const match=edit.segments[1].match!;
  for (const [path,offsets] of [[[0,3,1313],[0,1,219]],[[2624,2625,2626],[437,438,438]]]) {
    match.cropPath=[...path];
    assert.deepEqual(comparisonPlan(edit,null)?.offsets,[438,438,438,...offsets]);
    assert.deepEqual(match.cropPath,path);
  }
  match.cropPath=[2625,2626,2627];
  assert.equal(comparisonPlan(edit,1),null);
  match.cropPath=[0,1,2];
  Object.assign(edit.reference,{width:2160,height:3840});
  assert.equal(comparisonPlan(edit,1),null);
  Object.assign(edit.reference,fixture().reference);
  Object.assign(edit.sources[0],{width:7680,height:4320});
  assert.equal(comparisonPlan(edit,1),null);
});
