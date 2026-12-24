// Run from check_motion.py. Only the videos are passed to the matcher.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { checkStill } from "./check_still.mjs";

const file = name => resolve(process.argv[2], name);
const width = Number(process.argv[3] ?? 360);
assert.ok([360,720,1080].includes(width));
const local = process.argv.includes("--local");
const uhd = process.argv.includes("--uhd");
const hd = width !== 360 || uhd;
const sourceWidth = uhd ? 3840 : hd ? 1920 : 1280;
const rate = process.argv.find(arg => arg.startsWith("--rate="))?.slice(7);
const [num, den = 1] = rate ? rate.split("/").map(Number) : [hd ? 30 : 24];
const fps = num / den;
const json = async path => JSON.parse(await readFile(path, "utf8"));
const cuts = await json(file("cuts.json"));
const sources = cuts.map(c => file(c.source)).reverse();
const reference = file("moving.mp4");
const browser = await chromium.launch({ channel: process.env.TEST_BROWSER || "chrome" });
try {
  const page = await browser.newPage({ offline:true, locale:"en-US" });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("request", r => { if (/^https?:/i.test(r.url())) errors.push(r.url()); });

  async function save(name) {
    await page.click("#saveSession");
    const [download] = await Promise.all([page.waitForEvent("download"), page.click("#saveProgress")]);
    await download.saveAs(file(name));
    return json(file(name));
  }

  async function inputPage() {
    if (local) return page.waitForSelector("#launch");
    await page.waitForSelector('body[data-state="ready"]');
    await page.click("#open");
  }
  await page.goto(pathToFileURL(resolve(local ? "dist/SpliceBack-Local.html" : "dist/SpliceBack.html")).href);
  await inputPage();
  await page.setInputFiles("#refFile", reference);
  await page.setInputFiles("#srcFiles", sources);
  await page.check("#portrait");
  await page.click("#start");
  await page.waitForSelector('body:is([data-state="ready"],[data-state="error"])');
  assert.equal(await page.getAttribute("body","data-state"), "ready", await page.textContent("#error"));
  const before = await save("before.json");
  const format = c => [c.width,c.height,c.fps,c.frameCount];
  assert.deepEqual(format(before.edit.reference), [width,width*16/9,fps,cuts.at(-1).end]);
  assert.equal(before.edit.sources.length, sources.length);
  for (const source of before.edit.sources) {
    assert.deepEqual(format(source), [sourceWidth,sourceWidth*9/16,fps,hd ? 78 : 144]);
  }
  assert.ok(before.edit.segments.length && before.edit.segments.every(s => s.match === null));

  assert.ok(await page.isVisible("#findMotion"), "Motion unavailable at "+width+"px / "+fps+" fps");
  await page.click("#findMotion");
  await page.waitForFunction(() => document.getElementById("fillBar").hidden);
  assert.equal(await page.textContent("#fillError"), "");
  const choices = page.locator("#fillList input");
  assert.equal(await choices.count(), cuts.length, await page.textContent("#fillNote"));
  assert.equal(await page.locator("#fillList input:checked").count(), 0);
  assert.ok(await page.isDisabled("#fillApply"));
  const preview = [];
  for (let i=0; i<cuts.length; i++) {
    const {start,end,sourceStart} = cuts[i];
    await choices.nth(i).check();
    assert.equal(await page.innerText("#fillAt"), `Edit ${start} · Take ${sourceStart}`);
    const first = await page.innerText("#motionX");
    await page.click("#motionLast");
    await page.waitForSelector("#fillProbe:focus");
    assert.equal(await page.innerText("#fillAt"), `Edit ${end-1} · Take ${sourceStart+end-start-1}`);
    preview.push([first, await page.innerText("#motionX")]);
  }
  await page.click("#fillApply");
  await page.waitForSelector("#playhead:focus");
  await page.keyboard.press("Space");

  const saved = await save("moving.spliceback.json");
  assert.equal(saved.version, 4);
  const {edit} = saved;
  assert.equal(edit.segments.length, cuts.length);
  let maxDx = 0, maxX = 0;
  for (const [i, {source, start, end, sourceStart, x, dx}] of cuts.entries()) {
    const s = edit.segments[i];
    assert.deepEqual([s.start,s.end,s.status], [start,end,"matched"]);
    const m = s.match;
    assert.equal(m.manual, true);
    assert.equal(edit.sources.find(c => c.id === m.sourceId).name, source);
    assert.equal(m.sourceStart, sourceStart);
    assert.equal(m.cropPath.length, end-start);
    assert.deepEqual(preview[i], [m.cropPath[0]+" px",m.cropPath.at(-1)+" px"]);
    for (const [j,actual] of m.cropPath.entries()) {
      const error = Math.abs(actual - (x + dx*j));
      assert.ok(Number.isInteger(actual) && error <= 2,
        `Bad crop at frame ${start+j} in ${width}px edit: got ${actual}, expected ${x+dx*j} ± 2`);
      maxDx = Math.max(maxDx,error);
      maxX = Math.max(maxX,actual);
    }
  }
  if (uhd) assert.ok(maxX >= 2624, "Follow the crop to the far edge of the UHD take");
  if (hd) assert.ok(maxX > 876, "HD crop path must extend beyond the old 1280px travel range");
  await page.click("#undo");
  assert.deepEqual((await save("undo.json")).edit, before.edit);

  async function reopen(name) {
    await page.reload();
    await inputPage();
    await page.click("#resume");
    await page.setInputFiles("#sessionFile", file(name));
    await page.waitForSelector("#mediaDrop");
    await page.setInputFiles("#relinkMedia", [...sources, reference].reverse());
    await page.click("#restore");
    await page.waitForSelector("#projectFile", {state:"hidden"});
    // Relinking closes the dialog before the worker has decoded the media.
    await page.waitForSelector('body[data-state="ready"] #workspace');
  }
  await reopen("moving.spliceback.json");
  assert.deepEqual((await save("reopened.json")).edit, edit);
  await page.click("#open");
  assert.ok(await page.isChecked("#portrait"));
  await page.keyboard.press("Escape");
  await page.click("#export");
  await page.selectOption("#format", "portrait-mlt");
  assert.ok(await page.isHidden("#sizeChoice"));
  assert.ok(await page.isHidden("#media"));
  assert.match(await page.innerText("#sizeNote"), /Moving shots 2/);
  const [mlt] = await Promise.all([page.waitForEvent("download"),page.click("#save")]);
  assert.equal(mlt.suggestedFilename(), "moving-portrait.mlt");
  await mlt.saveAs(file("portrait.mlt"));
  const project = await readFile(file("portrait.mlt"), "utf8");
  assert.ok(project.includes(`frame_rate_num="${num}" frame_rate_den="${den}"`));
  assert.equal(project.match(/affineSizePosition/g)?.length, 1);
  assert.ok(!project.includes("moving.mp4"));
  if (local && (uhd || rate === undefined || num === 30000)) {
    // Cover the rotated files and a fractional clock in the offline build.
    // Reopening the HTML must never need the local project or the app.
    await page.fill("#playhead","55");
    await page.click("#compareExport");
    assert.equal(await page.getAttribute("#compareShot","aria-pressed"),"true");
    await page.click("#compareStart");
    await page.waitForSelector("#compareSave:visible", {timeout:60000});
    const [fileDownload] = await Promise.all([page.waitForEvent("download"),page.click("#compareSave")]);
    await fileDownload.saveAs(file("compare.html"));
    const preview = await browser.newPage({offline:true});
    preview.on("pageerror",e=>errors.push(e.message));
    preview.on("request",r=>{ if (/^https?:/i.test(r.url())) errors.push(r.url()); });
    await preview.goto(pathToFileURL(file("compare.html")).href);
    await preview.waitForSelector("#picture[data-frame='0']");
    const timing = JSON.parse(await preview.textContent("#timing"));
    const path = edit.segments[1].match.cropPath;
    assert.deepEqual(timing,{cuts:[0],fps,zh:false,offsets:path.map(x=>Math.round(640*x/sourceWidth))});
    await preview.fill("#seek",String(path.length-1));
    await checkStill(preview,47);
    await preview.fill("#seek","0");
    await checkStill(preview,0);
    await preview.close();
    await page.locator("#comparison .close").click();
    // Reframe the same interval at its native clock without changing review data.
    await page.click("#reframeOpen");
    await page.fill("#panSlider","271");
    await page.click("#panMake");
    await page.waitForSelector("#panSave:visible",{timeout:60000});
    await page.waitForFunction(()=>document.querySelector("#panMovie").readyState>=2);
    assert.deepEqual(await page.locator("#panMovie").evaluate((v,rate)=>
      [v.videoWidth,v.videoHeight,Math.round(v.duration*rate)],fps),[width,width*16/9,48]);
    const [rendered] = await Promise.all([page.waitForEvent("download"),page.click("#panSave")]);
    await rendered.saveAs(file("reframed.mp4"));
    await page.locator("#reframe .close").click();
    assert.deepEqual((await save("after-reframe.json")).edit,edit);
  }
  if (width === 1080 || process.argv.includes("--render")) {
    await page.click("#goCut");
    await page.waitForSelector("#render");
    if (uhd) assert.match(await page.innerText("#tagline"), /3840 × 2160/);
    assert.ok(await page.isEnabled("#render"),await page.textContent("#limit"));
    await page.click("#render");
    await page.waitForSelector("#download:visible, #limit:visible", {timeout:60000});
    assert.ok(await page.isVisible("#download"), await page.textContent("#limit"));
    assert.ok((await page.innerText("#movie")).startsWith(sourceWidth+" × "+(sourceWidth*9/16)));
    const [download] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
    await download.saveAs(file("wide.mp4"));
  }

  if (width === 1080) {
    // A v3 project can have all the right links but a single position per shot.
    // Upgrade one overlay, check Undo restores v3, then reopen the upgrade.
    const fixed = structuredClone(saved);
    fixed.version = 3;
    for (const s of fixed.edit.segments) {
      const {sourceId,sourceStart,cropPath} = s.match;
      s.match = {sourceId,sourceStart,cropX:cropPath[0],score:.95};
    }
    await writeFile(file("fixed.json"), JSON.stringify(fixed));
    await reopen("fixed.json");
    assert.equal(await page.innerText("#findMotion"), "Recheck framing");
    await page.click("#findMotion");
    await page.waitForSelector("#framingGuide");
    assert.equal(await choices.count(), cuts.length);
    assert.equal(await page.locator("#fillList input:checked").count(), 0);
    assert.ok(await page.isHidden("#preserveLabel"));
    await choices.nth(1).check();
    assert.equal(await page.innerText("#fillApply"), "Update framing");
    await page.click("#fillApply");
    const updated = await save("updated.json");
    assert.equal(updated.version, 4);
    const expected = structuredClone(fixed.edit);
    expected.segments[1].match = edit.segments[1].match;
    assert.deepEqual(updated.edit, expected);
    await page.click("#undo");
    const undone = await save("fixed-undo.json");
    assert.equal(undone.version, 3);
    assert.deepEqual(undone.edit, fixed.edit);
    await reopen("updated.json");
    assert.deepEqual((await save("reviewed.json")).edit, expected);
  }
  assert.deepEqual(errors, []);
  console.log(process.env.TEST_BROWSER || "chrome", browser.version(), "verified", width+"x"+edit.reference.height, fps+" fps,",
    cuts.length, "moving shots,", edit.reference.frameCount, "frames, max x", maxX,
    "px, max |dx|", maxDx, "px, undo and v4 reload.");
} finally { await browser.close(); }
