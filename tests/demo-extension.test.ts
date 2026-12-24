import assert from "node:assert/strict";
import test from "node:test";
import { demoExtension } from "../src/core/demo-extension.ts";
import type { Edit } from "../src/core/types.ts";

function demo(): Edit {
  const sources = ["geese","skyline","station"].map((id,i)=>({
    id, name:id+".mp4", fps:24, frameCount:[200,193,300][i], width:1280, height:720,
  }));
  return {
    portrait:true,
    reference:{id:"edit",name:"offset.mp4",fps:24,frameCount:240,width:360,height:640},
    sources,
    segments:[[0,55,1,8],[55,118,0,52],[118,185,2,9],[185,240,1,127]].map(([start,end,i,sourceStart])=>({
      start,end,status:"matched",alternatives:[],match:{sourceId:sources[i].id,sourceStart,score:1},
    })),
  };
}
const extend = (value:string, edit=demo())=>demoExtension(edit,new URLSearchParams("extend="+value));

test("the outside source frame is inclusive, even one frame beyond the cut",()=>{
  const edit = demo();
  for (const [source,before,after] of [[0,52,0],[51,1,0],[115,0,1],[162,0,48],[199,0,85]]) {
    const zero = {before:0,after:0};
    assert.deepEqual(extend("55-"+source,edit),{
      frame:before ? 55 : 117, trims:[zero,{before,after},zero,zero],
    });
  }
  assert.deepEqual(edit,demo());
});

test("the same frame can extend two different occurrences at opposite ends",()=>{
  const early = extend("0-70")!, late = extend("185-70")!;
  assert.equal(early.frame,54);
  assert.deepEqual(early.trims[0],{before:0,after:8});
  assert.equal(late.frame,185);
  assert.deepEqual(late.trims[3],{before:57,after:0});
  assert.deepEqual(extend("118-299")!.trims[2],{before:0,after:224});
});

test("ignore invalid coordinates, ambiguous requests and frames inside the cut",()=>{
  for (const s of ["","55-52","55-114","55-200","0-193","118-300","185-193","1-4",
    "55-04","055-4","55--1","55-4.5","55-4x","55-4&extend=55-5"]) assert.equal(extend(s),undefined,s);
});

test("stale links cannot change different, missing or unresolved media",()=>{
  for (const change of [
    (e:Edit)=>{ delete e.portrait; },
    (e:Edit)=>{ e.reference.name="tracking.mp4"; },
    (e:Edit)=>{ e.reference.fps=25; },
    (e:Edit)=>{ e.sources.pop(); },
    (e:Edit)=>{ e.sources[0].frameCount--; },
    (e:Edit)=>{ e.segments[0].match=null; },
    (e:Edit)=>{ e.segments[2].status="missing"; },
    (e:Edit)=>{ e.segments[3].match!.sourceStart--; },
    (e:Edit)=>{ e.segments[1].end--; },
  ]) {
    const edit = demo();
    change(edit);
    assert.equal(extend("55-4",edit),undefined);
  }
});
