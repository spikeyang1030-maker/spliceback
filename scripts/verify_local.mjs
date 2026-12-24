// Exercise the sample-free edition as a downloaded file, with Chrome offline.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { unzipSync } from "fflate";
import { chromium } from "playwright-core";

const name = "SpliceBack-Local.html";
const path = resolve("dist", name);
const url = pathToFileURL(path).href;
const zip = unzipSync(await readFile("dist/SpliceBack-Local.zip"));
assert.deepEqual(Object.keys(zip).sort(), ["LICENSE.txt", "README.txt", name]);
assert.ok((await readFile(path)).equals(zip[name]));
const html = Buffer.from(zip[name]).toString();
for (const value of ["MEDIA=[]", "TRACKING=null", "SILENT=null", "FIND_SET=null", "SINGLE_CLIP=null"])
  assert.ok(html.includes("const " + value + ";"));

const reference = resolve("demo/legacy/reference.mp4");
const {sources, cuts} = JSON.parse(await readFile("demo/manifest.json","utf8"));
const takes = sources.map(file => resolve("demo", file));
const issues = [];
const browser = await chromium.launch({channel:"chrome"});
try {
  const page = await browser.newPage({offline:true, locale:"en-US"});
  page.on("pageerror", error => issues.push(error.message));
  page.on("request", r => { if (!/^(file|data|blob):/.test(r.url())) issues.push(r.url()); });
  await page.addInitScript(() => {
    window.workers = 0;
    window.Worker = class extends Worker {
      constructor(...args) { super(...args); window.workers++; }
    };
  });
  await page.goto(url + "#zh");
  await page.waitForSelector("#launch");
  assert.ok(!await page.isChecked("#portrait"));
  assert.equal(await page.textContent("#lang"), "EN");
  for (const selector of ["#example","#loadDemo","#offline","#loading","#workspace"])
    assert.ok(await page.isHidden(selector));
  for (const width of [320, 768, 1366]) {
    await page.setViewportSize({width,height:768});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  }
  await page.click("#lang");
  await page.click("#resume");
  await page.waitForSelector("#projectFile");
  await page.keyboard.press("Escape");
  await page.waitForSelector("#launch #refFile");
  assert.ok(await page.isDisabled("#start"));
  await page.setInputFiles("#refFile", reference);
  await page.setInputFiles("#srcFiles", {name:"empty.mp4",mimeType:"video/mp4",buffer:Buffer.alloc(0)});
  assert.match(await page.textContent("#fileWarning"), /Empty file/);
  assert.ok(await page.isDisabled("#start"));
  await page.click("#fileList button");
  await page.setInputFiles("#srcFiles", reference);
  assert.ok(await page.isVisible("#fileWarning"));
  assert.ok(await page.isDisabled("#start"));
  await page.click("#fileList button");
  await page.setInputFiles("#srcFiles", takes);
  assert.equal(await page.evaluate(() => window.workers), 0);

  // Cancel immediately. A failed retry must also leave the selections in place.
  await page.evaluate(() => {
    document.querySelector("#start").click();
    document.querySelector("#cancel").click();
  });
  await page.waitForSelector("#launch");
  assert.equal(await page.evaluate(() => window.workers), 1);
  await page.check("#portrait");
  await page.click("#start");
  await page.waitForSelector('body[data-state="error"] #launch');
  await page.uncheck("#portrait");
  assert.ok(await page.isHidden("#notice"));
  assert.equal(await page.locator("#fileList button").count(), takes.length);
  await page.click("#start");
  await page.waitForSelector("#workspace");
  assert.equal(await page.locator("#shots button").count(), cuts.length);
  assert.ok(await page.isHidden("#example"));

  async function playback(id) {
    await page.waitForFunction(id => document.querySelector(id)?.readyState >= 2, id);
    await page.keyboard.press("Space");
    await page.waitForFunction(id => !document.querySelector(id)?.paused, id);
    await page.keyboard.press("Space");
    assert.ok(await page.locator(id).evaluate(v => v.paused));
  }
  await page.click("#goCut");
  await playback("#picture");
  for (const selector of ["#demo","#alternate","#soundDemo"]) assert.ok(await page.isHidden(selector));
  await page.click("#open");
  await page.setInputFiles("#finished", reference);
  await page.setInputFiles("#takes", takes);
  await page.setInputFiles("#session", resolve("demo/manifest.json"));
  await page.click("#pick .primary");
  await page.waitForSelector("#problem");
  await page.click("#open");
  assert.ok(await page.isDisabled("#fromPortrait"));
  await page.click("#removeSession");
  assert.ok(await page.isEnabled("#fromPortrait"));
  assert.equal(await page.inputValue("#session"), "");
  assert.equal(await page.locator("#takes").evaluate(input => input.files.length), takes.length);
  await page.click("#pick .primary");
  await page.waitForSelector("#busy", {state:"hidden"});
  assert.ok(await page.isHidden("#problem"), await page.textContent("#error"));
  await page.click("#goEdit");
  await playback("#ref");
  await page.click("#goCut");
  const start = Number(await page.inputValue("#in"));
  await page.click("#inMinus");
  assert.equal(Number(await page.inputValue("#in")), start-1);
  await page.click("#saveSession");
  const [download] = await Promise.all([page.waitForEvent("download"),page.click("#saveProgress")]);
  const buffer = await readFile(await download.path());

  // Restore a normal project via the portrait landing page, media out of order.
  await page.goto(url+"?portrait=1#zh");
  await page.waitForSelector("#launch");
  assert.ok(await page.isChecked("#portrait"));
  await page.click("#resume");
  await page.setInputFiles("#sessionFile", {name:download.suggestedFilename(),mimeType:"application/json",buffer});
  await page.waitForSelector("#mediaDrop");
  assert.ok(await page.isHidden("#reopenSample"));
  await page.setInputFiles("#relinkMedia", [...takes,reference].reverse());
  await page.click("#restore");
  await page.waitForSelector("#workspace");
  await page.click("#open");
  assert.equal(await page.isChecked("#portrait"), false);
  await page.keyboard.press("Escape");
  await page.click("#goCut");
  await page.waitForSelector("#desk");
  assert.equal(Number(await page.inputValue("#in")), start-1);
  assert.deepEqual(issues, []);
  console.log("Local ZIP, idle startup, cancel, retry, keyboard playback, trim and offline relink passed.");
} finally {
  await browser.close();
}
