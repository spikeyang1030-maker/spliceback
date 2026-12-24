// A shortened MP4 edit list can leave all the original frames in the file.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { BufferSource, EncodedPacketSink, Input, MP4 } from "mediabunny";
import { chromium } from "playwright-core";

const url = pathToFileURL(resolve("dist/SpliceBack-Local.html")).href;
const full = {name:"alpine.mp4", mimeType:"video/mp4", buffer:await readFile("demo/alpine.mp4")};
const prefix = {...full, name:"prefix.mp4", buffer:Buffer.from(full.buffer)};
// This silent fixture has one track, version-zero headers and one edit.
// Shorten only its presentation, leaving the sample table and B-frames intact.
for (const [box, offset] of [["mvhd",20], ["tkhd",24], ["elst",12]]) {
  const pos = prefix.buffer.indexOf(box);
  assert.ok(pos >= 0, box);
  assert.equal(prefix.buffer.readUInt32BE(pos + offset), 7000, box);
  prefix.buffer.writeUInt32BE(3500, pos + offset);
}

const browser = await chromium.launch({channel:"chrome"});
try {
  const page = await browser.newPage({offline:true,locale:"en-US"});
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));

  async function download(selector) {
    const [file] = await Promise.all([page.waitForEvent("download"), page.click(selector)]);
    return readFile(await file.path());
  }
  async function save() {
    await page.waitForSelector('#workspace:visible, body[data-state="error"], #sessionError:not(:empty)');
    assert.ok(await page.isVisible("#workspace"), await page.innerText("body"));
    await page.click("#saveSession");
    return download("#saveProgress");
  }
  async function recover(reference, source) {
    await page.goto(url);
    await page.setInputFiles("#refFile", reference);
    await page.setInputFiles("#srcFiles", source);
    await page.click("#start");
    return save();
  }

  const buffer = await recover(prefix, full);
  const {edit} = JSON.parse(buffer);
  assert.equal(edit.reference.fps, 24);
  assert.equal(edit.reference.frameCount, 84, "The finished video presents only 3.5 seconds");
  assert.equal(edit.sources[0].frameCount, 168);
  assert.deepEqual(edit.segments.map(s => [s.start, s.end, s.match?.sourceStart]), [[0,84,0]]);

  await page.goto(url);
  await page.click("#resume");
  await page.setInputFiles("#sessionFile", {name:"prefix.spliceback.json", mimeType:"application/json", buffer});
  await page.waitForSelector("#mediaDrop");
  await page.setInputFiles("#relinkMedia", [full, prefix]);
  await page.click("#restore");
  assert.deepEqual(JSON.parse(await save()).edit, edit);

  await page.click("#goCut");
  await page.click("#render");
  await page.waitForSelector("#download:visible, #limit:visible", {timeout:60000});
  assert.ok(await page.isVisible("#download"), await page.textContent("#limit"));
  const movie = new Input({formats:[MP4], source:new BufferSource(await download("#download"))});
  try {
    const sink = new EncodedPacketSink(await movie.getPrimaryVideoTrack());
    const times = [];
    for await (const packet of sink.packets(undefined, undefined, {metadataOnly:true})) times.push(packet.timestamp);
    assert.equal(times.length, 84);
    times.sort((a,b) => a-b).forEach((t,i) => assert.ok(Math.abs(t - i/24) < .0001, "Frame " + i));
  } finally { movie.dispose(); }

  // The hidden tail must also be unavailable when the shortened clip is a take.
  const reverse = JSON.parse(await recover(full, prefix)).edit;
  assert.equal(reverse.reference.frameCount, 168);
  assert.equal(reverse.sources[0].frameCount, 84);
  assert.equal(reverse.segments.at(-1).end, 168);
  const linked = reverse.segments.filter(s => s.match);
  assert.deepEqual(linked.map(s => [s.start, s.end, s.match.sourceStart]), [[0,84,0]]);
  // The same 3.5 seconds starting 36 frames into the original, not at a
  // keyframe. The existing offset compensates for B-frames. Keep it.
  const middle = {...prefix, name:"middle.mp4", buffer:Buffer.from(prefix.buffer)};
  const start = middle.buffer.indexOf("elst")+16;
  const scale = middle.buffer.readUInt32BE(middle.buffer.indexOf("mdhd")+16);
  middle.buffer.writeUInt32BE(middle.buffer.readUInt32BE(start)+1.5*scale,start);
  const cut = JSON.parse(await recover(middle,full)).edit;
  assert.deepEqual(cut.segments.map(s => [s.start,s.end,s.match?.sourceStart]), [[0,84,36]]);

  // A non-unit rate is not a straight cut. Never fall back to raw packets.
  const slow = {...middle, name:"slow.mp4", buffer:Buffer.from(middle.buffer)};
  slow.buffer.writeUInt32BE(32768,start+4);
  await page.goto(url);
  await page.setInputFiles("#refFile",slow);
  await page.setInputFiles("#srcFiles",full);
  await page.click("#start");
  await page.waitForSelector("#checkTitle:focus");
  assert.match(await page.innerText("#fileDetails li.flagged"),/playback range/);
  await page.click("#lang");
  assert.match(await page.innerText("#fileDetails li.flagged"),/播放范围/);
  await page.click("#start");
  await page.waitForSelector("#notice");
  assert.match(await page.innerText("#error"),/播放范围/);
  assert.deepEqual(errors, []);
  console.log("Verified MP4 presentation bounds in recovery, project reopen, Cut render and reverse matching.");
} finally { await browser.close(); }
