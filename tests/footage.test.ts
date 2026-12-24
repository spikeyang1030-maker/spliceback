import { test } from "node:test";
import assert from "node:assert/strict";
import { checkFootage, packetRates, type FileInfo } from "../src/core/footage.ts";

function take(...rates:number[]): FileInfo {
  return {rates, width:1280, height:720, count:96};
}
const ntsc = 30000/1001;
const finished = {...take(ntsc), width:360, height:640};

test("inspect timestamps in display order without hiding dropped or duplicate frames", () => {
  const times = Array.from({length:96}, (_,i)=>i/ntsc);
  [times[2],times[4]] = [times[4],times[2]];
  assert.deepEqual(packetRates(times),[ntsc]);
  assert.throws(()=>packetRates(times.filter((_,i)=>i!==4)),/VFR/);
  assert.throws(()=>packetRates([0,.04,.04,.08]),/VFR/);
  assert.throws(()=>packetRates([.04,.08,.12]),/START/);
});

test("the entire selection is checked against the reference, independent of file order", () => {
  const result = checkFootage([finished,take(30),take(ntsc),take(25),finished],true);
  assert.deepEqual(result.issues,["","MIXED","","MIXED","WIDE"]);
  assert.deepEqual(result.flagged,[1,3,4]);
  assert.equal(result.canExclude,true);
  assert.equal(checkFootage([finished,take(ntsc)],true).warning,false);
  assert.equal(checkFootage([finished,take(25),take(30)],true).canExclude,false);
  assert.equal(checkFootage([take(ntsc),take(30),take(ntsc)],true).canExclude,false);
  assert.equal(checkFootage([take(ntsc),take(ntsc),{...take(),issue:"LIMIT"}],false).canExclude,false);
});

test("short clips can fit more than one rate and cannot cast a deciding vote", () => {
  const times = Array.from({length:5}, (_,i)=>Math.round(i*1000/ntsc)/1000);
  const short = take(...packetRates(times));
  assert.ok(short.rates.includes(30) && short.rates.includes(ntsc));
  for (const rate of [30,ntsc]) {
    assert.equal(checkFootage([short,take(rate)],false).warning,false);
    assert.equal(checkFootage([take(rate),short],false).warning,false);
  }
  for (const rates of [[ntsc,30],[30,ntsc]]) {
    const result = checkFootage([short,...rates.map(r=>take(r))],false);
    assert.equal(result.conflict,true);
    assert.deepEqual(result.flagged,[]);
    assert.equal(result.canExclude,false);
  }
});
