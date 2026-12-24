// node scripts/verify_wide.mjs [path/to/SpliceBack-Wide.html]
// The embedded exercise runs offline. Pass --pack to also package the fixed-crop exercise.
import assert from "node:assert/strict";
import { unzipSync, zipSync } from "fflate";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const url = pathToFileURL(resolve(process.argv.slice(2).find(arg=>arg!=="--pack") ?? "dist/SpliceBack-Wide.html"));
const output = resolve(".cache/wide-demo");
// Timeline start, exclusive end, original file, source in, crop left (source pixels).
const shots = [
  [0, 55, "skyline.mp4", 8, 94],
  [55, 118, "geese.mp4", 52, 317],
  [118, 185, "station.mp4", 9, 584],
  [185, 240, "skyline.mp4", 127, 796],
];

// Parse the actual project downloads. MLT out points include the last frame.
function project(text) {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  const value = (el, key) => el.querySelector(key).textContent;
  const attr = (el, key) => Number(el.getAttribute(key));
  if (doc.documentElement.localName === "mlt") {
    const profile = doc.querySelector("profile");
    const size = [attr(profile,"width"), attr(profile,"height"), attr(profile,"frame_rate_num") / attr(profile,"frame_rate_den")];
    let cursor = 0;
    const cuts = Array.from(doc.querySelectorAll("#playlist0 > entry"), entry => {
      const start = cursor, first = attr(entry,"in");
      cursor += attr(entry,"out") + 1 - first;
      const chain = doc.getElementById(entry.getAttribute("producer"));
      return [start, cursor, value(chain,'property[name="resource"]'), first];
    });
    return {size, cuts};
  }
  const format = doc.querySelector("video > format > samplecharacteristics");
  const size = ["width", "height", "timebase"].map(k => Number(value(format,k)));
  if (value(format,"ntsc") !== "FALSE") throw new Error("Expected integer XML frame rate");
  const cuts = Array.from(doc.querySelectorAll("video > track > clipitem"), clip => {
    const file = doc.getElementById(clip.querySelector("file").id);
    const [start, end, first, last] = ["start","end","in","out"].map(k => Number(value(clip,k)));
    if (end-start !== last-first) throw new Error("Incorrect XML duration");
    return [start, end, value(file,"pathurl"), first];
  });
  return {size, cuts};
}

const browser = await chromium.launch({channel:process.env.TEST_BROWSER || "chrome"});
try {
  const page = await browser.newPage({offline:true, locale:"en-US", acceptDownloads:true});
  const issues = [];
  page.on("pageerror", e => issues.push(e.message));
  page.on("request", r => { if (/^https?:/i.test(r.url())) issues.push(r.url()); });

  async function ready() {
    await page.waitForSelector('body:is([data-state="ready"],[data-state="error"])', {timeout:120000});
    assert.equal(await page.getAttribute("body","data-state"), "ready", await page.textContent("#error"));
  }
  async function download(button) {
    const [file] = await Promise.all([page.waitForEvent("download"), page.click(button)]);
    return file;
  }
  async function save() {
    await page.click("#saveSession");
    const file = await download("#saveProgress");
    return readFile(await file.path());
  }
  async function overlay(id, x) {
    const box = page.locator(id);
    assert.ok(await box.isVisible());
    const actual = await box.evaluate(el => {
      const r = el.getBoundingClientRect(), video = el.parentElement.querySelector("video").getBoundingClientRect();
      return [r.left - video.left, r.width].map(v => Math.round(1280 * v / video.width));
    });
    assert.deepEqual(actual, [x, 404]);
  }

  await page.goto(url.href);
  await ready();
  assert.equal(await page.locator("#shots tr").count(), shots.length);
  for (const [i, [start,, name, first, x]] of shots.entries()) {
    await page.locator("#strip button").nth(i).click();
    assert.equal(await page.textContent("#sourceName"), name);
    assert.equal(await page.inputValue("#playhead"), String(start));
    assert.equal(await page.inputValue("#scan"), String(first));
    await overlay("#cropBox", x);
  }
  await page.click("#toggleCrop");
  assert.ok(await page.isHidden("#cropBox"));
  await page.click("#toggleCrop");
  await overlay("#cropBox", 796);

  await page.setViewportSize({width:320, height:700});
  await page.click("#lang");
  assert.equal(await page.getAttribute("html","lang"), "zh-CN");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.locator("#shots button").nth(1).click();
  assert.ok(await page.locator("#review").evaluate(d => d.scrollWidth <= d.clientWidth));
  await overlay("#reviewCrop", 317);
  await page.click("#diff");
  await page.waitForSelector("#delta");
  assert.deepEqual(await page.locator("#delta").evaluate(c => [c.width,c.height]), [359,640]);
  assert.ok(await page.isHidden("#reviewCrop"));
  await page.keyboard.press("Escape");
  await page.setViewportSize({width:1280, height:800});

  const buffer = await save();
  const saved = JSON.parse(buffer);
  assert.equal(saved.version, 3);
  assert.equal(saved.edit.portrait, true);
  assert.equal(saved.frame, 55);
  const names = new Map(saved.edit.sources.map(s => [s.id,s.name]));
  assert.deepEqual(saved.edit.segments.map(({start,end,match}) =>
    [start,end,names.get(match.sourceId),match.sourceStart,match.cropX]), shots);

  await page.reload();
  await ready();
  await page.click("#open");
  await page.click("#resume");
  await page.setInputFiles("#sessionFile", {name:"wide.spliceback.json", mimeType:"application/json", buffer});
  await page.click("#reopenSample");
  await page.waitForSelector("#projectFile", {state:"hidden"});
  await ready();
  await overlay("#cropBox", 317);
  assert.deepEqual(JSON.parse(await save()), saved);

  await page.click("#export");
  await page.selectOption("#format","portrait-mlt");
  const framed = await readFile(await (await download("#save")).path(), "utf8");
  assert.equal(framed.match(/>affineSizePosition</g)?.length, 1);
  const keys = framed.match(/name="transition.rect">([^<]+)</)[1].split(";");
  assert.deepEqual(keys.map(key=>Number(key.split("=")[0])), shots.flatMap(([start,end])=>[start,end-1]));
  assert.deepEqual(await page.evaluate(project, framed), {size:[360,640,24], cuts:shots.map(s=>s.slice(0,4))});

  for (const format of ["xml","mlt"]) {
    await page.click("#export");
    await page.selectOption("#format", format);
    assert.equal(await page.isChecked("#originalSize"), false);
    const normal = await download("#save");
    const timeline = await page.evaluate(project, await readFile(await normal.path(), "utf8"));
    assert.deepEqual(timeline.size, [360,640,24]);
    await page.click("#export");
    await page.selectOption("#format", format);
    await page.check("#originalSize");
    const file = await download("#save");
    const result = await page.evaluate(project, await readFile(await file.path(), "utf8"));
    assert.deepEqual(result, {size:[1280,720,24], cuts:shots.map(s => s.slice(0,4))});
    if (format === "mlt") await file.saveAs(resolve(output, "takes/recovered.mlt"));
  }
  await page.click("#goCut");
  await page.waitForSelector("#desk");
  await page.click("#render");
  await page.waitForSelector("#download:visible, #limit:visible", {timeout:120000});
  assert.ok(await page.isVisible("#download"), await page.textContent("#limit"));
  const movie = await download("#download");
  await movie.saveAs(resolve(output, "wide.mp4"));
  await page.waitForFunction(() => document.querySelector("#result").readyState >= 2);
  assert.deepEqual(await page.locator("#result").evaluate(v => [v.videoWidth,v.videoHeight,v.duration]), [1280,720,10]);
  await page.click("#project");
  assert.match(await page.textContent("#packageNote"), /16:9/);
  const zip = unzipSync(await readFile(await (await download("#save")).path()));
  assert.deepEqual(Object.keys(zip).sort(), ["LICENSE.txt","geese.mp4","recut.csv","recut.mlt","skyline.mp4","station.mp4"]);
  assert.deepEqual(await page.evaluate(project, Buffer.from(zip["recut.mlt"]).toString("utf8")),
    {size:[1280,720,24], cuts:shots.map(s => s.slice(0,4))});
  await page.click("#inMinus");
  await page.click("#goEdit");
  await page.waitForSelector("#workspace");
  assert.match(await page.textContent("#introHint"), /original timing/);
  await page.click("#saveSession");
  assert.match(await page.textContent("#trimNote"), /trims on 1 shot/);
  const trimmed = JSON.parse(await readFile(await (await download("#saveProgress")).path(), "utf8"));
  assert.equal(trimmed.version, 3);
  assert.equal(trimmed.trims[1].before, 1);
  assert.deepEqual(issues, []);
  if (process.argv.includes("--pack")) {
    // Only package the same takes that visitors can inspect on the reveal page.
    const files = {
      "README.txt":await readFile("docs/reveal-project.txt"),
      "LICENSE.txt":zip["LICENSE.txt"],
      "wide.mlt":zip["recut.mlt"], "portrait.mlt":Buffer.from(framed),
      "cuts.csv":zip["recut.csv"], "review.spliceback.json":buffer,
      "offset.mp4":await readFile(resolve(output,"offset.mp4")),
    };
    for (const name of names.values()) {
      const original = await readFile(resolve("docs/reveal/takes",name));
      assert.ok(original.equals(zip[name]), "Unexpected demo take "+name);
      files[name] = original;
    }
    const archive = zipSync(files,{level:0,mtime:new Date(2024,0,1)});
    const restored = unzipSync(archive);
    for (const [name,bytes] of Object.entries(files)) assert.ok(Buffer.from(bytes).equals(restored[name]),name);
    await writeFile(resolve(output,"SpliceBack-timeline.zip"),archive);
    console.log("Packaged both Shotcut projects and original media in", archive.length, "bytes.");
  }
  console.log("Verified four shots and crops, 320px Chinese review, difference, v3 reload, XML, MLT, 10s landscape MP4, project ZIP and trims.");
} finally { await browser.close(); }
