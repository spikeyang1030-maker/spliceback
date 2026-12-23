import { test } from "node:test";
import assert from "node:assert/strict";
import { confirmsTiming } from "../src/core/motion.ts";
import { GRID_H, GRID_W, type Track } from "../src/core/types.ts";

const cells = GRID_W * GRID_H;
const motion = Int8Array.from({length:120 * cells}, (_,i)=> ((i*31+Math.floor(i/13))%47)-23);
const clip: Track = {id:"a",name:"a.mp4",width:320,height:180,frameCount:120,
  fps:24,motion,pixels:new Uint8Array(0)};
const reference = {...clip,id:"r",motion:motion.slice(5*cells,55*cells),frameCount:50};
function fit(sourceStart:number, track = clip) {
  return {track,candidate:{sourceId:track.id,sourceStart,score:.9}};
}
test("brightness changes only confirm the existing spatial leader, excluding the cut itself", () => {
  const changed = {...reference, motion:reference.motion.slice()};
  changed.motion.fill(-64,0,cells);
  assert.ok(confirmsTiming(changed,0,50,[fit(5),fit(4),fit(6)]));
  assert.ok(!confirmsTiming(changed,0,50,[fit(6),fit(5)]));
});
test("never resolve ties across files, disjoint takes or short, still and repeating sequences", () => {
  assert.ok(!confirmsTiming(reference,0,50,[fit(5),fit(6,{...clip,id:"b"})]));
  assert.ok(!confirmsTiming({...reference,width:160,height:90},0,50,[fit(5),fit(6)]));
  assert.ok(!confirmsTiming(reference,0,50,[fit(5),fit(59)]));
  assert.ok(!confirmsTiming(reference,0,17,[fit(5),fit(6)]));
  assert.ok(!confirmsTiming({...reference,motion:new Int8Array(50*cells)},0,50,[fit(5),fit(6)]));
  const periodic = {...clip,motion:Int8Array.from(motion,(_,i)=>i%cells%32)};
  assert.ok(!confirmsTiming(periodic,0,50,[fit(5,periodic),fit(6,periodic)]));
});
