// node scripts/verify_tracking.mjs [path/to/SpliceBack-Wide.html]
// Uses the independent crop positions written by scripts/field/wide_demo.py.
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { BufferSource, Input, MP4 } from "mediabunny";
import { unzipSync, strFromU8 } from "fflate";
import { chromium } from "playwright-core";

const editor = pathToFileURL(resolve(process.argv[2] ?? "dist/SpliceBack-Wide.html"));
const output = resolve(".cache/track-check");
await mkdir(output, {recursive:true});
const {cuts, profiles, frames, fps, crop, sourceSize} =
  JSON.parse(await readFile(".cache/wide-demo/moving/manifest.json"));
const {reference, xByFrame} = profiles.offset;
assert.equal(cuts.length, 4);
assert.equal(xByFrame.length, frames);

function verifyLinks({version, edit}, expected) {
  assert.equal(version, 4);
  assert.equal(edit.reference.name, reference);
  const names = new Map(edit.sources.map(s => [s.id, s.name]));
  const links = edit.segments.filter(s => s.match);
  assert.deepEqual(links.map(({start,end,match}) =>
    ({start,end,source:names.get(match.sourceId),sourceStart:match.sourceStart})), expected);
  for (const {start,end,match} of links) {
    assert.deepEqual(match.cropPath, xByFrame.slice(start,end), `Crop at frames [${start},${end})`);
  }
}

const browser = await chromium.launch({channel:"chrome"});
try {
  const page = await browser.newPage({offline:true, locale:"en-US", acceptDownloads:true});
  const issues = [];
  page.on("pageerror", e => issues.push(e.message));
  page.on("request", r => { if (/^https?:/i.test(r.url())) issues.push(r.url()); });
  async function download(button, path) {
    const [file] = await Promise.all([page.waitForEvent("download"),page.click(button)]);
    if (!path) return file.path();
    await file.saveAs(path);
    return path;
  }
  async function save(path) {
    await page.click("#saveSession");
    return JSON.parse(await readFile(await download("#saveProgress", path)));
  }
  const checks = page.locator("#fillList li input");
  async function offers(count) {
    await checks.first().waitFor({timeout:120000});
    assert.equal(await checks.count(), count);
    assert.equal(await page.locator("#fillList input:checked").count(), 0);
    assert.ok(await page.isDisabled("#fillApply"));
  }
  // Wait for both media seeks, then measure the visible mask in original pixels.
  async function pair(cut, frame, review) {
    const take = cut.sourceStart + frame - cut.start;
    const videos = review ? ["fillPortrait","fillWide"] : ["ref","source"];
    await page.waitForFunction(({videos,frame,take,fps}) => videos.every((id,i) => {
      const v = document.getElementById(id);
      return !v.seeking && v.readyState >= 2 && Math.floor(v.currentTime * fps) === (i ? take : frame);
    }), {videos,frame,take,fps});
    const box = page.locator(review ? "#fillCrop" : "#cropBox");
    assert.ok(await box.isVisible());
    const measured = await box.evaluate(el => {
      const rect = el.getBoundingClientRect(), video = el.parentElement.querySelector("video");
      const screen = video.getBoundingClientRect();
      return [rect.left-screen.left,rect.width].map(px => Math.round(px*video.videoWidth/screen.width));
    });
    assert.deepEqual(measured, [xByFrame[frame],crop.width], `Crop on frame ${frame}`);
  }

  await page.goto(editor.href+"?track=1#zh");
  await offers(cuts.length);
  await page.click("#fillClose");
  await page.waitForSelector("#findMotion:focus");
  const base = await save();
  assert.equal(base.version,3);
  async function portraitExport() {
    await page.click("#export");
    await page.selectOption("#format", "portrait-mlt");
    return page.textContent("#sizeNote");
  }
  await portraitExport();
  assert.ok(await page.isDisabled("#save"));
  assert.ok(await page.isDisabled("#media"));
  await page.keyboard.press("Escape");
  await page.click("#findMotion");
  await offers(cuts.length);
  assert.equal(await page.isChecked("#preserveCuts"),false);
  await page.check("#preserveCuts");
  for (const check of await checks.all()) await check.check();
  await page.click("#fillApply");
  const preserved = await save();
  const boundaries = new Set(preserved.edit.segments.map(s=>s.start));
  for (const s of base.edit.segments) assert.ok(boundaries.has(s.start));
  for (const {start,end,match} of preserved.edit.segments) {
    const cut = cuts.find(c=>c.start<=start && end<=c.end);
    assert.equal(match.sourceStart,cut.sourceStart+start-cut.start);
    assert.deepEqual(match.cropPath,xByFrame.slice(start,end));
  }
  await page.click("#undo");
  assert.deepEqual(await save(),base);
  await page.click("#findMotion");
  await offers(cuts.length);
  await checks.nth(1).check();
  await page.click("#fillApply");
  await page.waitForSelector("#playhead:focus");
  const focus = await page.locator("#playhead").evaluate(b=>{
    const {top,bottom}=b.getBoundingClientRect();
    return {top,bottom,height:innerHeight};
  });
  assert.ok(focus.top>=0 && focus.bottom<=focus.height, JSON.stringify(focus));
  await page.keyboard.press("Space");
  const partial = await save();
  verifyLinks(partial, [cuts[1]]);
  const fallback = frames - (cuts[1].end-cuts[1].start);
  assert.ok((await portraitExport()).includes(String(fallback)));
  const incomplete = unzipSync(await readFile(await download("#media")));
  assert.ok(incomplete[reference]);
  assert.ok(strFromU8(incomplete["portrait.mlt"]).includes(reference));
  await page.keyboard.press("Escape");

  // The second scan may only offer unresolved ranges. Undo each batch separately.
  await page.click("#findMotion");
  await offers(cuts.length-1);
  for (const check of await checks.all()) await check.check();
  await page.click("#fillApply");
  const merged = await save();
  verifyLinks(merged, cuts);
  assert.deepEqual(merged.edit.segments[1], partial.edit.segments.find(s => s.match));
  await page.click("#undo");
  assert.deepEqual(await save(), partial);
  await page.click("#undo");
  assert.deepEqual(await save(), base);

  await page.click("#findMotion");
  await offers(cuts.length);
  for (const [i,cut] of cuts.entries()) {
    await checks.nth(i).check();
    await page.click("#motionLast");
    await page.waitForSelector("#fillProbe:focus");
    await pair(cut, cut.end-1, true);
    await page.click("#motionFirst");
    await page.waitForSelector("#fillProbe:focus");
    await pair(cut, cut.start, true);
  }
  await page.click("#fillApply");
  assert.equal(await page.locator("#shots tr").count(), cuts.length);
  const frame = Math.floor((cuts[2].start+cuts[2].end)/2);
  await page.fill("#playhead", String(frame));
  await pair(cuts[2], frame, false);
  const project = resolve(output, "tracked.spliceback.json");
  const saved = await save(project);
  assert.equal(saved.version, 4);
  assert.equal(saved.frame, frame);
  assert.deepEqual(saved.edit, merged.edit);

  // Start from the fixed-crop exercise so reopening must restore the moving media.
  await page.goto(editor.href+"#zh");
  await page.click("#open");
  await page.click("#resume");
  await page.setInputFiles("#sessionFile", project);
  await page.click("#reopenSample");
  await page.waitForSelector("#projectFile", {state:"hidden"});
  await pair(cuts[2], frame, false);
  assert.deepEqual(await save(), saved);
  for (const [i,cut] of cuts.entries()) {
    await page.locator("#strip button").nth(i).click();
    assert.equal(await page.textContent("#sourceName"), cut.source);
    await pair(cut, cut.start, false);
    await page.fill("#playhead", String(cut.end-1));
    await pair(cut, cut.end-1, false);
  }

  // The difference image replaces the wide monitor, so hide its old mask.
  await page.locator("#shots button").nth(1).click();
  await page.fill("#probe", "32");
  await page.waitForSelector("#reviewCrop");
  await page.click("#diff");
  await page.waitForSelector("#delta");
  assert.ok(await page.isHidden("#reviewCrop"));
  await page.click("#diff");
  assert.ok(await page.isVisible("#reviewCrop"));
  await page.fill("#frame",String(cuts[1].sourceStart+1));
  assert.ok(await page.isHidden("#reviewCrop"));
  assert.ok(await page.isDisabled("#diff"));
  await page.keyboard.press("Escape");

  assert.match(await portraitExport(), /关键帧 38/);
  const bundle = unzipSync(await readFile(await download("#media", resolve(output,"SpliceBack-portrait.zip"))));
  const mlt = strFromU8(bundle["portrait.mlt"]);
  assert.deepEqual(Object.keys(bundle).sort(),
    [...new Set(cuts.map(c=>c.source)),"portrait.mlt","LICENSE.txt","README.txt"].sort());
  assert.equal(mlt.includes(reference), false);
  assert.equal(mlt.match(/>affineSizePosition</g)?.length,1);
  assert.equal(mlt.match(/name="transition.rect">([^<]+)</)[1].split(";").length,38);
  assert.ok(strFromU8(bundle["README.txt"]).includes("38 position keys"));
  assert.equal(await readFile(await download("#save"), "utf8"), mlt);
  await page.click("#export");
  assert.equal(await page.inputValue("#format"), "otio");
  await page.selectOption("#format", "otio");
  const timeline = JSON.parse(await readFile(await download("#save")));
  const clips = timeline.tracks.children.find(t => t.kind === "Video").children;
  assert.deepEqual(clips.map(c => {
    const {start_time, duration} = c.source_range;
    const media = c.media_references[c.active_media_reference_key];
    return [media.target_url,start_time.value,start_time.rate,duration.value,duration.rate];
  }), cuts.map(c => [c.source,c.sourceStart,fps,c.end-c.start,fps]));

  await page.click("#goCut");
  await page.click("#render");
  await page.waitForSelector("#download:visible, #limit:visible", {timeout:120000});
  assert.ok(await page.isVisible("#download"), await page.textContent("#limit"));
  const path = await download("#download", resolve(output, "recovered.mp4"));
  const movie = new Input({formats:[MP4], source:new BufferSource(await readFile(path))});
  try {
    const track = await movie.getPrimaryVideoTrack();
    assert.deepEqual([await track.getDisplayWidth(),await track.getDisplayHeight()], sourceSize);
    assert.equal((await track.computePacketStats()).packetCount, frames);
    assert.equal(await track.computeDuration(), frames/fps);
  } finally { movie.dispose(); }
  assert.deepEqual(issues, []);
  console.log(`Verified offline review, undo, ${cuts.length} shots, ${frames} exact crops, v4 reopen, editable portrait ZIP, OTIO and ${sourceSize.join("x")} MP4.`);
} finally { await browser.close(); }
