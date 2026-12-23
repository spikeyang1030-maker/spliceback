import assert from "node:assert/strict";
import test from "node:test";
import { BLOCK, RATE, calibration, measuredDelay, packetLayout } from "../src/core/aac-timing.ts";

test("Keep a complete preroll and end at the last audible sample for each encoder delay", () => {
  for (const delay of [0,1,256,1024,1600,2112,4096]) {
    for (const length of [1,800,1024,1025,480480,576000,120*RATE]) {
      const {leading,discard,count,last} = packetLayout(length,delay);
      assert.equal(leading + delay - discard * BLOCK, BLOCK);
      assert.ok(leading >= BLOCK && leading < 2 * BLOCK);
      assert.ok(last > 0 && last <= BLOCK);
      assert.equal((count - 2) * BLOCK + last, length);
    }
  }
  for (const n of [0,-1,NaN,2.9,120*RATE+1]) assert.throws(() => packetLayout(n,0));
  for (const d of [-1,4097,1.25,Infinity]) assert.throws(() => packetLayout(1,d));
});

test("Calibrate the decoded sample position, including non-packet-sized delays", () => {
  const probe = calibration();
  for (const delay of [0,1024,1600,2112,4096]) {
    const pcm = new Float32Array(probe.length / 2);
    for (let i = 0; i < pcm.length - delay; i++) pcm[i+delay] = .7*probe[2*i]+.02*Math.sin(i);
    assert.equal(measuredDelay(probe,pcm),delay);
  }
});

test("Fail closed if the measured delay changes, audio disappears or the tail is missing", () => {
  const probe = calibration();
  const left = probe.filter((_,i) => !(i % 2));
  assert.throws(() => measuredDelay(probe,new Float32Array(left.length)));
  assert.throws(() => measuredDelay(probe,left.slice(0,left.length/2)));
  left.copyWithin(5*BLOCK+1,5*BLOCK);
  assert.throws(() => measuredDelay(probe,left));
});
