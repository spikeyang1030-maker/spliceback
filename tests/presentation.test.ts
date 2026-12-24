import assert from "node:assert/strict";
import test from "node:test";
import { coversPicture, videoWindow } from "../src/core/presentation.ts";

function word(value: number) {
  const out = Buffer.alloc(4);
  out.writeUInt32BE(value);
  return out;
}
function box(name: string, ...payload: Buffer[]) {
  const data = Buffer.concat(payload);
  return Buffer.concat([word(data.length + 8),Buffer.from(name),data]);
}
function movie({wide=false, offset=1024, rate=65536, entries=1, length=10000,
                trackLength=10000, edits=true, double=false, type="soun", scale=1000} = {}) {
  const full = word(wide ? 0x1000000 : 0);
  const dates = Buffer.alloc(wide ? 16 : 8);
  const time = (n:number) => wide ? Buffer.concat([word(0),word(n)]) : word(n);
  const elst = box("elst",full,word(entries),time(length),time(offset),word(rate));
  const trak = box("trak",
    box("tkhd",full,dates,word(7),word(0),time(trackLength)),
    box("mdia",box("hdlr",word(0),word(0),Buffer.from(type)),box("mdhd",full,dates,word(48000))),
    ...(edits ? [box("edts",elst)] : []));
  const moov = box("moov",box("mvhd",full,dates,word(scale)),trak,...(double ? [trak] : []));
  // Extended-size media data with misleading box names must be skipped.
  return Buffer.concat([word(1),Buffer.from("mdat"),word(0),word(24),Buffer.from("moovelst"),moov]);
}
const covers = (data:Buffer) => coversPicture(new Blob([new Uint8Array(data)]),10,48000);

test("movie timing supports 32-bit and 64-bit headers with or without an edit list", async () => {
  for (const wide of [true,false]) {
    assert.ok(await covers(movie({wide})));
    assert.ok(await covers(movie({wide,edits:false})));
    assert.ok(await covers(movie({wide,offset:0})));
    assert.equal(await covers(movie({wide,length:5000})),false);
    assert.equal(await covers(movie({wide,trackLength:5000})),false);
  }
});

test("do not accept ambiguous edits, rate changes or invalid movie boundaries", async () => {
  for (const change of [{offset:2048},{entries:2},{rate:32768},{double:true},{offset:0xffffffff}]) {
    assert.equal(await covers(movie(change)),false);
  }
  const normal = movie();
  for (const malformed of [normal.subarray(0,-1),normal.subarray(0,6),Buffer.alloc(0),
    Buffer.concat([word(4),Buffer.from("free"),normal]),
    Buffer.concat([normal,box("moof")]),Buffer.concat([normal,normal])]) {
    assert.equal(await covers(malformed),false);
  }
});

const asFile = (bytes: Buffer) => new Blob([new Uint8Array(bytes)]);

test("video edits bound the selected track on the movie clock, even with 64-bit times", async () => {
  for (const wide of [true,false]) {
    const settings = {type:"vide", wide, offset:72000, length:7000, trackLength:7000, scale:2000};
    const bounds = await videoWindow(asFile(movie(settings)),1);
    assert.equal(bounds?.start,0);
    assert.ok(Math.abs(bounds!.end - 3.4995) < 1e-9);
    assert.equal(await videoWindow(asFile(movie({...settings,edits:false})),1),null);
    assert.deepEqual(await videoWindow(asFile(movie({...settings,double:true})),2),bounds);
    await assert.rejects(videoWindow(asFile(movie(settings)),2), /PRESENTATION/);
  }
});

test("refuse ambiguous video edits instead of revealing unpresented frames", async () => {
  for (const change of [{entries:2},{offset:0xffffffff},{rate:0},{rate:32768},
    {scale:0},{scale:1,trackLength:10001},{trackLength:12000},{length:0,trackLength:0}]) {
    await assert.rejects(videoWindow(asFile(movie({type:"vide", ...change})),1), /PRESENTATION/);
  }
  await assert.rejects(videoWindow(asFile(movie()),1), /PRESENTATION/); // audio only
  await assert.rejects(videoWindow(asFile(movie({type:"vide"}).subarray(0,-1)),1), /PRESENTATION/);
});
