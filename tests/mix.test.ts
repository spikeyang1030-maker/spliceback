import assert from "node:assert/strict";
import test from "node:test";
import { checkMix } from "../src/core/mix.ts";

function frames(rate = 48000, lead = 1, tail = 0) {
  const step = 1024 / rate;
  return Array.from({length: lead + 47}, (_,i) => ({
    timestamp:(i - lead) * step, duration:step - (i === lead + 46 ? tail / rate : 0), byteLength:100,
  }));
}
async function* list(items: ReturnType<typeof frames>) { yield* items; }

test("mono and stereo with common AAC priming, padding and clipped tails", async () => {
  for (const rate of [44100,48000]) for (const channels of [1,2]) for (const lead of [0,1]) {
    for (const tail of [0,511]) {
      const duration = (47*1024 - 511) / rate;
      const summary = await checkMix("mp4a.40.2",channels,rate,duration,list(frames(rate,lead,tail)));
      assert.deepEqual(summary,{status:"ready",channels,sampleRate:rate});
    }
  }
});
test("decline a delayed, shortened, overlapping or missing mix", async () => {
  const packets = frames();
  const expect = async (items: ReturnType<typeof frames>, duration = 1) =>
    assert.equal((await checkMix("mp4a.40.2",2,48000,duration,list(items))).status,"timing");
  await expect([]);
  await expect(packets.slice(0,-1));
  await expect(packets,.95);
  await expect(packets.filter((_,i) => i !== 12));
  await expect([...packets.slice(0,10),packets[9],...packets.slice(10)]);
  for (const shift of [-.3,-.01,.01,.3]) {
    await expect(packets.map(p => ({...p,timestamp:p.timestamp+shift})));
  }
  for (const invalid of [{timestamp:NaN},{duration:.002},{duration:0},{duration:NaN},{byteLength:0}]) {
    await expect(packets.map((p,i) => i === 6 ? {...p,...invalid} : p));
  }
});
test("other audio layouts do not enable a potentially misleading A1", async () => {
  for (const [codec,channels,rate] of [
    ["mp4a.40.2",6,48000],["mp4a.40.2",2,32000],["mp4a.40.5",2,48000],["opus",1,48000],
  ] as const) {
    assert.equal((await checkMix(codec,channels,rate,1,list(frames()))).status,"unsupported");
  }
});
