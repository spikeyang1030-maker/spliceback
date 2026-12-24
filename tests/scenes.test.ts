import test from "node:test";
import assert from "node:assert/strict";
import { detectCuts, splitMovie } from "../src/core/scenes.ts";
import { toCsv, toMlt, toOtio, toXmeml } from "../src/core/export.ts";
import { validateEdit } from "../src/core/timing.ts";
import { STRIDE, type Clip, type Track } from "../src/core/types.ts";

const clip: Clip = {id:"reference",name:"one & only.mp4",width:640,height:360,fps:24,frameCount:96};
function movie(brightness:number[]): Track {
  const pixels = new Uint8Array(brightness.length * STRIDE);
  brightness.forEach((y,i)=>pixels.fill(y,i*STRIDE,(i+1)*STRIDE));
  return {...clip,frameCount:brightness.length,pixels};
}
const strong=(track:Track)=>detectCuts(track).cuts;
const run=(n:number,y:number)=>Array<number>(n).fill(y);

test("a change belongs at the first new frame, including the return to a prior shot",()=>{
  const track=movie([...run(20,10),...run(8,83),...run(6,135),...run(19,10)]);
  assert.deepEqual(strong(track),[20,28,34]);
  assert.deepEqual(strong(movie([10,10,160,160])),[2]);
  assert.deepEqual(strong(movie([10,160,160])),[]);
  assert.throws(()=>strong({...track,frameCount:1}),/DATA/);
});

test("fades, a tiny overlay, and flashes lasting one or two frames do not create cuts",()=>{
  for (const n of [1,2]) {
    assert.deepEqual(strong(movie([...run(15,40),...run(n,255),...run(14,41)])),[]);
  }
  const fade=Array.from({length:11},(_,i)=>20*i);
  assert.deepEqual(strong(movie([...run(9,0),...fade,...run(9,200)])),[]);
  const track=movie(run(60,25));
  for(let i=12;i<40;i++) track.pixels.fill(255,i*STRIDE,i*STRIDE+9);
  assert.deepEqual(strong(track),[]);
});

test("a persistent low-contrast jump differs from a passing change in part of the image",()=>{
  assert.deepEqual(detectCuts(movie([...run(6,75),...run(6,85)])),{cuts:[],suggestions:[6]});
  const local=movie(run(12,75));
  for(let i=6;i<12;i++) local.pixels.fill(105,i*STRIDE,i*STRIDE+STRIDE/3);
  assert.deepEqual(detectCuts(local),{cuts:[],suggestions:[]});
  assert.deepEqual(strong(movie([...run(7,75),...run(2,90),...run(7,75)])),[]);
});

test("an abrupt colour change with little luma change is visible",()=>{
  const track=movie(run(25,0));
  for(let i=0;i<track.pixels.length;i+=3) {
    if(i<STRIDE*12) track.pixels[i]=180;
    else track.pixels[i+1]=92;
  }
  assert.deepEqual(strong(track),[12]);
});

test("manual boundaries can include one-frame shots, no cuts, and non-integer frame rates",()=>{
  const ref={...clip,fps:30000/1001};
  assert.equal(splitMovie(ref,[]).segments.length,1);
  const edit=splitMovie(ref,[1,2,95]);
  assert.deepEqual(edit.segments.map(s=>[s.start,s.end]),[[0,1],[1,2],[2,95],[95,96]]);
  const mlt=toMlt(edit,"",true);
  assert.match(mlt,/frame_rate_num="30000" frame_rate_den="1001"/);
  assert.match(mlt,/<entry producer="chain0" in="95" out="95"/);
  assert.match(mlt,/<entry producer="mix" in="0" out="95"/);
  assert.match(mlt,/one &amp; only.mp4/);
  const tracks=JSON.parse(toOtio(edit,"",true)).tracks.children;
  assert.deepEqual(tracks.map((t:{kind:string;children:unknown[]})=>[t.kind,t.children.length]),[["Video",4],["Audio",1]]);
  assert.equal(tracks[1].children[0].source_range.duration.value,96);
  assert.match(toXmeml(edit),/<in>2<\/in><out>95<\/out>/);
  assert.match(toCsv(edit),/2,95,kept,"one & only.mp4",2,95,/);
});

test("export-only split mode can't invent sources, alternatives or recovered matches",()=>{
  for(const cuts of [[0],[-1],[2,2],[10,9],[3.5],[NaN],[96],[120]]) {
    assert.throws(()=>splitMovie(clip,cuts),/DATA/);
  }
  const edit=splitMovie(clip,[34]);
  assert.throws(()=>validateEdit({...edit,splitOnly:undefined}),/DUPLICATE/);
  assert.throws(()=>validateEdit({...edit,portrait:true}),/DATA/);
  assert.throws(()=>validateEdit({...edit,sources:[{...clip,id:"other",name:"other.mp4"}]}),/DATA/);
  edit.segments[0].status="missing";
  assert.throws(()=>toCsv(edit),/DATA/);
});

test("a moved shot has separate timeline and media clocks in every export",()=>{
  const order=[1,0,3,2];
  const edit=splitMovie(clip,[12,55,95],order);
  order.reverse();
  assert.deepEqual(edit.segments.map(s=>s.start),[0,12,55,95]);
  assert.deepEqual(toCsv(edit).trim().split("\r\n").slice(1),[
    '0,43,kept,"one & only.mp4",12,55,',
    '43,55,kept,"one & only.mp4",0,12,',
    '55,56,kept,"one & only.mp4",95,96,',
    '56,96,kept,"one & only.mp4",55,95,',
  ]);
  const tracks=JSON.parse(toOtio(edit,"",true)).tracks.children;
  const ranges=(i:number)=>tracks[i].children.map((c:{source_range:{start_time:{value:number};duration:{value:number}}})=>
    [c.source_range.start_time.value,c.source_range.duration.value]);
  assert.deepEqual(ranges(0),[[12,43],[0,12],[95,1],[55,40]]);
  assert.deepEqual(ranges(1),[[0,96]]);
  assert.match(toXmeml(edit),/<start>55<\/start><end>56<\/end>\s*<in>95<\/in><out>96<\/out>/);
  assert.deepEqual([...toMlt(edit,"",true).matchAll(/<entry producer="chain0" in="(\d+)" out="(\d+)"\/>/g)]
    .slice(1).map(a=>[+a[1],+a[2]]),[[12,54],[0,11],[95,95],[55,94]]);
});

test("the output order must visit every shot exactly once, and only in split mode",()=>{
  for (const order of [[],[0],[0,1,2],[1,1],[-1,1],[1,2],[1,0.5],[NaN,1],Array(2)]) {
    assert.throws(()=>splitMovie(clip,[8],order),/DATA/);
  }
  const edit=splitMovie(clip,[9,64],[2,0,1]);
  assert.throws(()=>toMlt({...edit,splitOnly:undefined}),/DATA/);
  edit.splitOrder![0]=0;
  assert.throws(()=>toCsv(edit),/DATA/);
  for (const encode of [toCsv,toMlt,toXmeml,toOtio]) {
    assert.equal(encode(splitMovie(clip,[6,9],[0,1,2])),encode(splitMovie(clip,[6,9])));
  }
});
