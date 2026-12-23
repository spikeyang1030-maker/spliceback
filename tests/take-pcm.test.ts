import assert from "node:assert/strict";
import test from "node:test";
import {
  AudioSample, BufferTarget, CustomAudioDecoder, EncodedAudioPacketSource, EncodedPacket,
  Mp4OutputFormat, Output, registerDecoder,
} from "mediabunny";
import { takePcm } from "../src/take-pcm.ts";

// Use a real MP4 sample table and edit list. Replace WebCodecs in Node with
// a decoder whose left channel reports source time, right its negative.
class RampDecoder extends CustomAudioDecoder {
  static supports(codec: string) { return codec === "aac"; }
  init() {}
  close() {}
  flush() {}
  decode(packet: EncodedPacket) {
    const {sampleRate, numberOfChannels: n} = this.config;
    const [index, fault] = packet.data;
    if (index === 22 && fault === 1) return; // Drop a decoded block.
    const data = new Float32Array(1024 * n);
    for (let i = 0; i < data.length; i++) {
      const time = ((index - 1) * 1024 + Math.floor(i / n)) / sampleRate;
      data[i] = i % n ? -time : time;
    }
    if (index === 22 && fault === 2) data[0] = NaN;
    this.onSample(new AudioSample({data, format:"f32", numberOfChannels:n, sampleRate,
      timestamp:packet.timestamp}));
  }
}
registerDecoder(RampDecoder);

async function source(rate = 48000, channels = 2, lead = 1, fault = 0) {
  const target = new BufferTarget();
  const movie = new Output({format:new Mp4OutputFormat(), target});
  const track = new EncodedAudioPacketSource("aac");
  movie.addAudioTrack(track);
  await movie.start();
  // AudioSpecificConfig for AAC-LC at 44.1 or 48 kHz.
  const description = new Uint8Array([rate === 44100 ? 0x12 : 0x11,
    (rate === 44100 ? 0 : 0x80) | (channels << 3)]);
  const decoderConfig = {codec:"mp4a.40.2", sampleRate:rate, numberOfChannels:channels, description};
  for (let i = -lead; i * 1024 < rate; i++) {
    const packet = new EncodedPacket(Uint8Array.of(i+1, fault), "key", i * 1024 / rate, 1024 / rate);
    await track.add(packet, {decoderConfig});
  }
  await movie.finalize();
  return new File([target.buffer!], "take.mp4");
}

function shot(file: File, sourceStart = 0, length = 24, fps = 24) {
  const clip = {id:"cam", name:file.name, fps, frameCount:Math.round(fps), width:64, height:64};
  return {clip, file, sourceStart, length};
}

test("preserve levels, trim AAC priming and padding, resample mono, and return to a previous take", async () => {
  const a = await source(), b = await source(44100, 1, 0);
  const cuts = [shot(a, 18, 6), shot(b, 6, 12), shot(a, 0, 6)];
  const ratios: number[] = [];
  const pcm = await takePcm(cuts, 24, new AbortController().signal, p => ratios.push(p));
  assert.equal(pcm.length, 2 * 48000);
  for (let i = 0; i < 48000; i++) {
    const mono = i >= 12000 && i < 36000;
    const expected = (i + (mono ? 0 : i < 12000 ? 36000 : -36000)) / 48000;
    assert.ok(Math.abs(pcm[2*i] - expected) < .000003);
    assert.equal(pcm[2*i+1], mono ? pcm[2*i] : -pcm[2*i]);
  }
  assert.equal(ratios.at(-1), 1);
  assert.ok(ratios.length > 1 && ratios.every((p,i) => p > (ratios[i-1] ?? -1) && p <= 1));
});

test("preserve a half-sample 44.1 kHz in point when resampling an odd 24 fps frame", async () => {
  const take = shot(await source(44100, 1), 7, 5);
  const pcm = await takePcm([take], 24, new AbortController().signal, () => {});
  assert.equal(pcm.length, 20000);
  // Stay outside the filter's clamped endpoints. The synthetic take is a
  // linear ramp whose amplitude is the source time, in seconds.
  for (let i = 10; i < 9990; i++) {
    assert.ok(Math.abs(pcm[2*i] - (7/24 + i/48000)) < .000003);
  }
});

test("round cumulative NTSC cuts, never borrow the first sample beyond a cut", async () => {
  const a = await source(), fps = 30000/1001;
  // Offset the 1601/1602 sample pattern so some cuts need one extra sample.
  const cuts = Array.from({length:30}, (_, i) => shot(a, (30-i) % 30, 1, fps));
  const pcm = await takePcm(cuts, fps, new AbortController().signal, () => {});
  const at = (frame: number) => Math.round(frame * 48000 / fps);
  assert.equal(pcm.length, 2 * 48048);
  for (const [i, cut] of cuts.entries()) {
    const start = at(cut.sourceStart), end = at(cut.sourceStart + 1);
    for (let j = at(i); j < at(i+1); j++) {
      const sample = Math.min(end - 1, start + j - at(i));
      assert.equal(pcm[2*j], Math.fround(sample / 48000));
    }
  }
});

test("reject unverified, incomplete and corrupt audio, excessive duration and cancellation", async () => {
  const good = shot(await source());
  const controller = new AbortController();
  const check = (cuts: ReturnType<typeof shot>[]) =>
    assert.rejects(takePcm(cuts, 24, controller.signal, () => {}), /RENDER_AUDIO/);
  await check([good, shot(new File([], "bad.mp4"))]);
  for (const fault of [1, 2]) await check([shot(await source(48000, 2, 1, fault))]);
  await check(Array(121).fill(good));
  await assert.rejects(takePcm([good], 24, controller.signal, () => controller.abort()), {name:"AbortError"});
});
