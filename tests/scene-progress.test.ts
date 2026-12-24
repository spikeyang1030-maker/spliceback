import assert from "node:assert/strict";
import test from "node:test";
import { openSceneProgress, saveSceneProgress, type SceneProgress } from "../src/core/scene-progress.ts";

const clip = { id:"finished", name:"private name.mp4", frameCount:240, width:640, height:360, fps:24 };
const video = new File(["test video"],clip.name);
const edit = (): SceneProgress => ({cuts:[55,119,185],frame:122,layout:{order:[2,0,3,1],selected:3}});
const read = (text:string)=>openSceneProgress(new Blob([text]),video,clip);

test("cuts freeze at save time, preserve selection and reopen with renamed media",async()=>{
  const current=edit();
  const saving=saveSceneProgress(video,clip,current);
  current.cuts.pop();
  current.layout!.order.reverse();
  const text=await saving;
  assert.ok(!text.includes(clip.name) && !text.includes("test video"));
  const renamed=new File([video],"changed.mp4");
  assert.deepEqual(await openSceneProgress(new Blob([text]),renamed,{...clip,name:renamed.name}),edit());
});

test("restore an empty cut list and the last playable frame without an order",async()=>{
  const state={cuts:[],frame:239,layout:null};
  assert.deepEqual(await read(await saveSceneProgress(video,clip,state)),state);
});

test("do not apply a valid edit to another file of the same size or a different timebase",async()=>{
  const data=new Blob([await saveSceneProgress(video,clip,edit())]);
  const other=new File(["Test video"],clip.name);
  assert.equal(video.size,other.size);
  await assert.rejects(openSceneProgress(data,other,clip),/CUT_VIDEO/);
  for (const change of [{fps:25},{frameCount:241},{width:720},{height:720}]) {
    await assert.rejects(openSceneProgress(data,video,{...clip,...change}),/CUT_VIDEO/);
  }
});

test("bad cuts, indices, non-permutations and extra data are never applied",async()=>{
  const doc=JSON.parse(await saveSceneProgress(video,clip,edit()));
  for (const change of [
    {frame:0},{frame:240},{frame:2.5},{cuts:[0,12,180]},{cuts:[55,55,80]},
    {cuts:[55,118,240]},{cuts:[11,19,15]},{cuts:[12.5,118,185]},
    {cuts:[1,"2",4]},{cuts:[]},{layout:{order:[2,0,3,1],selected:4}},
    {layout:{order:[1,2,2,3],selected:0}},{layout:{order:[1,2,4,3],selected:0}},
    {layout:{order:[0,1,2,3],selected:-1}},{layout:{order:[0,1,2,3],selected:1.2}},
    {layout:false},{source:"unused.mov"}
  ]) {
    await assert.rejects(read(JSON.stringify({...doc,progress:{...edit(),...change}})),/CUT_PROGRESS/);
  }
  for (const text of ["", "{","null",JSON.stringify({...doc,version:2}),JSON.stringify({...doc,extra:1})]) {
    await assert.rejects(read(text),/CUT_PROGRESS/);
  }
  const oversized=new Blob([" ".repeat(1024*1024+1)]);
  oversized.text=()=>assert.fail("oversized file read");
  await assert.rejects(openSceneProgress(oversized,video,clip),/CUT_PROGRESS/);
});

test("large cut lists remain editable, reordering is bounded to 2–256 shots",async()=>{
  const reference={...clip,frameCount:120000};
  const cuts=Array.from({length:reference.frameCount-1},(_,i)=>i+1);
  const data=await saveSceneProgress(video,reference,{cuts,frame:1,layout:null});
  assert.ok(data.length < 1024*1024);
  assert.deepEqual((await openSceneProgress(new Blob([data]),video,reference)).cuts,cuts);
  for (const n of [1,2,256,257]){
    const state={cuts:cuts.slice(0,n-1),frame:1,layout:{order:Array.from({length:n},(_,i)=>n-i-1),selected:0}};
    const saving=saveSceneProgress(video,reference,state);
    if (n===1 || n===257) await assert.rejects(saving,/CUT_PROGRESS/);
    else assert.deepEqual(await openSceneProgress(new Blob([await saving]),video,reference),state);
  }
});
