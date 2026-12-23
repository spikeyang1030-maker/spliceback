import assert from "node:assert/strict";
import test from "node:test";
import { AudioSample, CustomAudioDecoder, registerDecoder } from "mediabunny";
import type { EncodedPacket } from "mediabunny";
import { readAudioGuide } from "../src/audio-media.ts";

function wave(rate: number, channels: number, bits: number, data: Blob, format = 1) {
  const header = Buffer.alloc(44);
  header.write("RIFF");
  header.writeUInt32LE(36 + data.size, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(format, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(rate, 24);
  const stride = channels * bits / 8;
  header.writeUInt32LE(rate * stride, 28);
  header.writeUInt16LE(stride, 32);
  header.writeUInt16LE(bits, 34);
  header.write("data", 36);
  header.writeUInt32LE(data.size, 40);
  return new File([header, data], "sound.wav");
}

test("fractional 44.1 kHz downsampling preserves stereo levels and packet boundaries", async () => {
  const pcm = new Int16Array(44100 * 2 * 2);
  // +0.75 left, -0.25 right, except for one exact tenth of a second.
  for (let i = 0; i < pcm.length; i += 2) {
    if (i >= 2 * 44100 && i < 2 * 48510) continue;
    pcm[i] = 24576;
    pcm[i+1] = -8192;
  }
  const ratios: number[] = [];
  const {samples,video} = await readAudioGuide(wave(44100,2,16,new Blob([pcm])), "mix", p => ratios.push(p));
  assert.equal(video, undefined);
  assert.equal(samples.length, 16000);
  assert.ok(samples.every((value,i) => Math.abs(value - (i >= 8000 && i < 8800 ? 0 : .25)) < 1e-6));
  assert.equal(ratios.at(-1), 1);
  assert.ok(ratios.length > 1 && ratios.every((p,i) => p > (ratios[i-1] ?? -1) && p <= 1));
});

test("retain 24-bit and floating point PCM precision, including sample zero", async () => {
  const pcm = new Uint8Array([1,0,0, 0,0,128, 0,0,64, 255,255,255]);
  const {samples} = await readAudioGuide(wave(8000,1,24,new Blob([pcm])), "mix");
  assert.deepEqual([...samples], [2**-23, -1, .5, -(2**-23)]);
  const floats = new Float32Array(48000);
  floats.fill(-.5, 0, 6);
  floats.fill(.125, 47994);
  const result = await readAudioGuide(wave(48000,1,32,new Blob([floats]),3), "mix");
  assert.equal(result.samples.length, 8000);
  assert.equal(result.samples[0], -.5);
  assert.equal(result.samples.at(-1), .125);
  assert.ok(result.samples.subarray(1,-1).every(v => v === 0));
});

test("reject unsupported roles, bad PCM and unsuitable channel layouts", async () => {
  const data = new Blob([new Uint8Array(480)]);
  await assert.rejects(readAudioGuide(wave(48000,1,16,data), "video"), /AUDIO_VIDEO/);
  await assert.rejects(readAudioGuide(new File([data], "fake.mp3"), "mix"), /AUDIO_MIX/);
  await assert.rejects(readAudioGuide(wave(48000,6,16,data), "mix"), /AUDIO_MIX/);
  const bad = new Blob([new Float32Array([0,NaN,0])]);
  await assert.rejects(readAudioGuide(wave(8000,1,32,bad,3), "mix"), /AUDIO_DECODE/);
});

test("decline an over-hour track before decoding it", async () => {
  const minute = new Blob([new Uint8Array(8000 * 60)]);
  const long = new Blob([...Array(60).fill(minute), new Uint8Array(2)]);
  await assert.rejects(readAudioGuide(wave(8000,1,8,long), "mix"), /AUDIO_LIMIT/);
});

test("honor MP3 encoder delay and end padding exactly once", async () => {
  // Exercise real demuxing in Node. Stand in for WebCodecs with a known
  // pulse at the first audible sample after 576 + 529 frames of preroll.
  class PulseDecoder extends CustomAudioDecoder {
    static supports(codec: string) { return codec === "mp3"; }
    init() {}
    close() {}
    flush() {}
    decode(packet: EncodedPacket) {
      const data = new Float32Array(1152 * 2);
      if (packet.timestamp < 0) data.fill(.75, 1105 * 2, 1111 * 2);
      this.onSample(new AudioSample({data, format:"f32", numberOfChannels:2, sampleRate:48000,
        timestamp:packet.timestamp}));
    }
  }
  registerDecoder(PulseDecoder);
  const packet = Buffer.alloc(384);
  packet.set([0xff, 0xfb, 0x94, 0]); // MPEG-1 Layer III, 128 kbps, 48 kHz stereo
  const header = Buffer.from(packet);
  header.write("Info",36);
  header.writeUInt32BE(1,40);
  header.writeUInt32BE(5,44);
  header.write("LAME",48);
  header.set([0x24,0x05,0x40],48+21); // 576 delay, 1344 padding
  const file = new File([header,packet,packet,packet,packet,packet], "trim.mp3");
  const {samples} = await readAudioGuide(file,"mix");
  assert.equal(samples.length, 640); // (5 * 1152 - 576 - 1344) / 6
  assert.equal(samples[0], .75);
  assert.ok(samples.subarray(1).every(v => v === 0));
});
