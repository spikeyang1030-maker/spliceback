import assert from "node:assert/strict";
import test from "node:test";
import { findAudioAnchors } from "../src/core/audio-index.ts";
import { audioEdit } from "../src/core/audio-align.ts";
import { splitAt } from "../src/core/review.ts";
import { toAudioMlt } from "../src/core/export.ts";

const rate=8000;
const camera={id:"camera",name:"interview.mp4",fps:25,frameCount:500,width:640,height:360};
let seed=196;
const source=Float32Array.from({length:20*rate},()=> {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return .32*(seed/2**32-.5);
});
function recover(mix: Float32Array, fps=25) {
  return audioEdit({...camera,fps,frameCount:Math.round(20*fps)},"episode.wav",
    source,mix,findAudioAnchors(source,mix));
}

test("assemble a reordered, gain-adjusted episode without accumulating frame-rounding errors",()=>{
  const mix = new Float32Array(8*rate);
  const shots = [[0,17384,10*rate],[17384,34126,rate],[34126,8*rate,6*rate]];
  for (const [start,end,offset] of shots) {
    for (let i=start;i<end;i++) mix[i]=source[i+offset]*(start ? .48 : 1);
  }
  for (const fps of [25,30000/1001]) {
    const edit=recover(mix,fps);
    assert.equal(edit.reference.frameCount,Math.ceil(8*fps));
    assert.equal(edit.segments.length,shots.length);
    for (const [index,s] of edit.segments.entries()) {
      const [a,,offset]=shots[index];
      assert.ok(Math.abs(s.start-a*fps/rate)<=1);
      assert.equal(s.status,"matched");
      assert.equal(s.match!.sourceStart-s.start,Math.round(offset*fps/rate));
    }
  }
});

test("collapse sub-frame changes on the same picture, preserving single-frame skips and manual cuts",()=>{
  const mix = new Float32Array(4*rate);
  const anchors = [];
  for (const [i,offset] of [0,4,8,320].entries()) {
    mix.set(source.slice(i*rate+offset,(i+1)*rate+offset),i*rate);
    for(let at=i*rate+1200;at<=(i+1)*rate-1200;at+=800)
      anchors.push({at,offset,score:i===1 ? .875 : 1,ambiguous:false});
  }
  const edit=audioEdit(camera,"podcast.wav",source,mix,anchors);
  assert.deepEqual(edit.segments.map(s=>[s.start,s.end,s.match?.sourceStart,s.match?.score]),
    [[0,75,0,.875],[75,100,76,1]]);
  const xml=toAudioMlt(splitAt(edit,0,25));
  assert.ok(xml.includes('<entry producer="chain0" in="0" out="24"/>'));
  assert.ok(xml.includes('<entry producer="chain0" in="25" out="74"/>'));
  assert.ok(xml.includes('<entry producer="chain0" in="76" out="100"/>'));
});

test("new intro, ad and outro stay blank and never shift later speech",()=>{
  const mix = new Float32Array(11*rate).map((_,i)=>.06*Math.cos(.18*i));
  mix.set(source.subarray(rate,4*rate),2*rate);
  mix.set(source.subarray(10*rate,12*rate),7*rate);
  const edit=recover(mix);
  assert.deepEqual(edit.segments.map(s=>s.status),["missing","matched","missing","matched","missing"]);
  assert.deepEqual(edit.segments.map(s=>s.start),[0,50,125,175,225]);
  assert.equal(edit.segments[3].match!.sourceStart,250);
  assert.equal(edit.segments.at(-1)!.end,275);
});

test("silence and inconclusive matches have no automatic picture",()=>{
  const mix = new Float32Array(rate*3+1);
  const silent=recover(mix);
  assert.equal(silent.reference.frameCount,76);
  assert.deepEqual(silent.segments,[{start:0,end:76,status:"missing",match:null,alternatives:[]}]);
  const hits=[2000,2800,3600,4400].map(at=>({at,offset:100,score:.99,ambiguous:true}));
  hits[1].ambiguous=false;
  const edit=audioEdit(camera,"episode.wav",source,mix,hits);
  assert.deepEqual(edit.segments,silent.segments);
});

test("use the unrounded duration for a cut ending between guide samples",()=>{
  const clip={...camera,fps:24,frameCount:480};
  const duration=161/24;
  const mix=source.slice(0,Math.round(rate*duration));
  const hits=findAudioAnchors(source,mix);
  for (const tail of [0,1/48000]) {
    const edit=audioEdit(clip,"trim.mp3",source,mix,hits,duration+tail);
    assert.equal(edit.segments.length,1);
    assert.equal(edit.reference.frameCount,tail ? 162 : 161);
    assert.equal(edit.segments[0].end,edit.reference.frameCount);
  }
});
