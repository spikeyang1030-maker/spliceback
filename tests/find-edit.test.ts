import assert from "node:assert/strict";
import test from "node:test";
import { findEdit } from "../src/core/find-edit.ts";
import { portraitInSet, type FileInfo } from "../src/core/footage.ts";
import { STRIDE, type Track } from "../src/core/types.ts";

function track(id:string,frames:number[]): Track {
  const pixels = new Uint8Array(STRIDE*frames.length);
  for (const [n,value] of frames.entries()) {
    let x = value+100;
    for (let k=0;k<STRIDE;k++) {
      x = (Math.imul(x,1664525)+1013904223)>>>0;
      pixels[n*STRIDE+k]=x>>>24;
    }
  }
  return {id,name:id+".mp4",frameCount:frames.length,width:640,height:360,fps:24,pixels};
}
const run = (first:number,n:number)=>Array.from({length:n},(_,i)=>first+i);
const a = track("final",run(0,200));
const b = track("B",run(300,200));
const c = track("C",run(600,200));
const ref = track("camera", [...run(309,61),...run(28,62),...run(391,49)]);

test("suggest an edit from sequences, independently of names and input order",()=>{
  for (const set of [[a,b,c,ref],[ref,c,b,a],[b,ref,a,c]]) {
    const hint=findEdit(set)!;
    assert.equal(set[hint.index],ref);
    assert.deepEqual(hint.support.map(h=>set[h.source].id).sort(),["B","final"]);
    assert.ok(hint.support.every(h=>h.frames>=24 && h.frames%12===0));
  }
});

test("a short repeated excerpt is still evidence for its source",()=>{
  const edit=track("E",[...run(320,48),...run(36,48),...run(320,48),...run(36,48)]);
  const set=[track("a",run(0,96)),edit,track("b",run(300,96))];
  assert.equal(findEdit(set)?.index,1);
});

test("stand aside on single sources, ambiguous origins or competing edits",()=>{
  assert.equal(findEdit([ref,a]),undefined);
  assert.equal(findEdit([a,b,c]),undefined);
  assert.equal(findEdit([ref,a,b,{...b,id:"copy"}]),undefined);
  const other=track("other",[...run(607,60),...run(113,68)]);
  assert.equal(findEdit([a,ref,b,c,other]),undefined);
  assert.equal(findEdit([ref,a,{...b,fps:30}]),undefined);
});

test("two trims of one camera take do not turn the uncut master into an edit",()=>{
  const set=[track("whole",run(0,180)),track("one",run(5,68)),track("two",run(89,68))];
  assert.equal(findEdit(set),undefined);
});

test("a low-resolution copy of one edit is not a second source",()=>{
  const proxy = {...ref,id:"proxy",width:320,height:180,
    pixels:ref.pixels.map((n,i)=>Math.min(255,n+i%5))};
  assert.equal(findEdit([a,b,ref,proxy]),undefined);
  assert.equal(findEdit([proxy,c,b,a])?.index,0);
});

test("matching stills or isolated frames do not establish an edit",()=>{
  const fixed=(n:number,count:number)=>Array(count).fill(n);
  const edit=track("E",[...fixed(25,60),...fixed(97,60)]);
  assert.equal(findEdit([edit,track("a",fixed(25,100)),track("b",fixed(97,100))]),undefined);
  assert.equal(findEdit([track("E",run(0,96).map(i=>i%2?i:300+i)),a,b]),undefined);
});

test("the format suggestion requires one portrait export and only 16:9 takes",()=>{
  const wide:FileInfo={width:1280,height:720,rates:[24],count:120};
  const tall={...wide,width:360,height:640};
  assert.equal(portraitInSet([wide,wide,tall]),2);
  assert.equal(portraitInSet([tall,wide]),0);
  for (const files of [[],[tall],[tall,tall,wide],[wide,wide],[wide,{...tall,width:720}],
    [tall,{...wide,issue:"LIMIT"}],[tall,{...wide,width:1440}]]) {
    assert.equal(portraitInSet(files),-1);
  }
});
