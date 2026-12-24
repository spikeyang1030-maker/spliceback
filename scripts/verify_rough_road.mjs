// Called by scripts/field/check_portrait.py. Omit mesa.mp4, used twice in the edit.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const dir = process.argv[2];
const browser = await chromium.launch({channel:"chrome"});
try {
  const page = await browser.newPage({offline:true, locale:"en-US", acceptDownloads:true});
  const issues = [];
  page.on("pageerror", e => issues.push(e.message));
  page.on("request", r => { if (/^https?:/i.test(r.url())) issues.push(r.url()); });
  async function save(button, name) {
    const [file] = await Promise.all([page.waitForEvent("download"), page.click(button)]);
    await file.saveAs(resolve(dir, name));
  }
  await page.goto(new URL("../dist/SpliceBack.html", import.meta.url).href);
  await page.waitForSelector('body[data-state="ready"]');
  await page.click("#open");
  await page.setInputFiles("#refFile", resolve(dir, "offset.mp4"));
  await page.setInputFiles("#srcFiles", ["moonrise.mp4","alpine.mp4"].map(s => resolve("demo", s)));
  await page.check("#portrait");
  await page.click("#start");
  await page.waitForSelector('body:is([data-state="ready"],[data-state="error"])');
  assert.equal(await page.getAttribute("body","data-state"), "ready", await page.textContent("#error"));
  assert.ok(await page.isDisabled("#goCut"));
  await page.click("#rough");
  assert.deepEqual(await page.locator("#roughShots b").allTextContents(), ["#01","#03"]);
  assert.equal(await page.textContent("#wideTotal"), "Wide 150 frames");
  assert.equal(await page.textContent("#verticalTotal"), "Portrait 90 frames");
  await save("#roughProject", "rough.zip");
  await page.click("#roughStart");
  await page.waitForSelector("#roughSave:visible, #roughStart:visible", {timeout:60000});
  assert.ok(await page.isVisible("#roughSave"), await page.textContent("#roughStatus"));
  await save("#roughSave", "rough.mp4");
  assert.deepEqual(issues, []);
} finally { await browser.close(); }
