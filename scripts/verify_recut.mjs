// The small public comparison is independent of the single-file recovery tool.
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { chromium } from "playwright-core";

const url = new URL("../docs/recut/index.html", import.meta.url);
const {cuts} = JSON.parse(await readFile(new URL("../demo/manifest.json", import.meta.url), "utf8"));
const browser = await chromium.launch({ channel: "chrome", headless: true });
const issues = [];
if (process.env.RECUT_SCREENSHOTS) await mkdir(".cache/recut", {recursive:true});
try {
  for (const width of [1280, 940, 390, 320]) {
    const locale = width === 390 || width === 940 ? "zh-CN" : "en-US";
    const page = await browser.newPage({ viewport: {width, height:840}, locale, offline:true });
    page.setDefaultTimeout(6500);
    page.on("pageerror", e => issues.push(e.message));
    page.on("request", r => { if (!r.url().startsWith("file:")) issues.push(r.url()); });
    await page.goto(url.href);
    const seek = page.locator("#seek");
    const video = page.locator("video:visible");
    const source = page.locator("#source");
    async function geometry() {
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      const bounds = await page.locator("#longer").boundingBox();
      assert.ok(bounds && bounds.y + bounds.height < 840);
    }
    async function frame(n) {
      await page.waitForFunction(i => {
        const v = document.querySelector("video:not([hidden])");
        return !v.seeking && v.readyState >= 2 && Math.floor(v.currentTime * 24) === i;
      }, n);
      assert.equal(await seek.inputValue(), String(n));
    }
    async function snapshot(slug) {
      if (process.env.RECUT_SCREENSHOTS) {
        await page.screenshot({path:".cache/recut/"+width+"-"+slug+".png", fullPage:true});
      }
    }
    await frame(184);
    assert.equal(await source.textContent(), "05 · moonrise.mp4");
    assert.equal(await video.evaluate(v => v.duration), 10);
    assert.equal(await page.locator("html").getAttribute("lang"), locale.slice(0,2) === "zh" ? "zh-CN" : "en");
    await geometry();
    await snapshot("initial");
    await page.locator("#longer").click();
    await page.waitForFunction(() => {
      const v = document.querySelector("video:not([hidden])");
      return v.duration === 12 && !v.paused && v.currentTime > 160/24;
    });
    await page.locator("#play").click();
    assert.equal(await video.evaluate(v => v.paused),true);
    for (const n of [0,41,42,93,94,141,142,183,184,231,232,287]) {
      await seek.fill(String(n));
      await frame(n);
      assert.equal(await page.locator("#extra").isVisible(), n >= 184 && n < 232);
      const shot = cuts.findLastIndex(cut => n >= cut.start);
      assert.equal(await source.textContent(), "0" + (shot+1) + " · " + cuts[shot].source);
      if (n === 184) await snapshot("added");
    }
    await page.locator("#language").click();
    await geometry();
    await frame(287);
    await page.locator("#original").click();
    await page.waitForFunction(() => {
      const v = document.querySelector("video:not([hidden])");
      return v.duration === 10 && !v.paused && v.currentTime > 160/24;
    });
    await page.locator("#screen").click();
    await seek.fill("184");
    await frame(184);
    assert.equal(await page.locator("#addition").isVisible(), false);
    assert.equal(await page.locator("#extra").isVisible(), false);
    assert.equal(await page.locator("#problem").isVisible(), false);
    await page.close();
    console.log("Compared both renders at", width, "px and switched languages.");
  }
  assert.deepEqual(issues, []);
} finally {
  await browser.close();
}
