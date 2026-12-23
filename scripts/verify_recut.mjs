// The small public comparison is independent of the single-file recovery tool.
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright-core";

const url = new URL("../docs/recut/index.html", import.meta.url);
const {cuts} = JSON.parse(await readFile(new URL("../demo/manifest.json", import.meta.url), "utf8"));
const browser = await chromium.launch({ channel: "chrome", headless: true, args:["--mute-audio"] });
const issues = [];
const shots = process.env.RECUT_SCREENSHOTS_DIR || (process.env.RECUT_SCREENSHOTS && ".cache/recut");
if (shots) await mkdir(shots, {recursive:true});
try {
  for (const width of [1280, 940, 390, 320]) {
    const locale = width === 390 || width === 940 ? "zh-CN" : "en-US";
    const height = width === 320 ? 568 : 840;
    const page = await browser.newPage({ viewport: {width, height}, locale, offline:true, hasTouch:width < 600 });
    page.setDefaultTimeout(6500);
    page.on("pageerror", e => issues.push(e.message));
    const requests = [];
    page.on("request", r => {
      requests.push(r.url());
      if (!r.url().startsWith("file:")) issues.push(r.url());
    });
    await page.goto(url.href);
    const seek = page.locator("#seek");
    const video = page.locator("video");
    const source = page.locator("#source");
    async function geometry() {
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      const bounds = await page.locator("#compare").boundingBox();
      assert.ok(bounds && bounds.y + bounds.height <= height, JSON.stringify(bounds));
    }
    async function frame(n) {
      await page.waitForFunction(i => {
        const v = document.querySelector("video");
        return !v.seeking && v.readyState >= 2 && Math.floor(v.currentTime * 24) === i;
      }, n);
      assert.equal(await seek.inputValue(), String(n));
    }
    async function snapshot(slug) {
      if (shots) {
        await page.screenshot({path:join(shots,width+"-"+slug+".png"), fullPage:true});
      }
    }
    await frame(184);
    assert.ok(await video.evaluate(v => v.paused && v.muted));
    assert.ok(!requests.some(item => item.endsWith("/extended.mp4")));
    assert.equal(await page.locator("#sound").getAttribute("aria-pressed"),"false");
    assert.equal(await source.textContent(), "05 · moonrise.mp4");
    assert.equal(await video.evaluate(v => v.duration), 10);
    assert.equal(await page.locator("html").getAttribute("lang"), locale.slice(0,2) === "zh" ? "zh-CN" : "en");
    await geometry();
    await snapshot("initial");
    await page.locator("#longer").click();
    await page.waitForFunction(() => {
      const v = document.querySelector("video");
      return v.duration === 12 && !v.paused && v.currentTime > 160/24;
    });
    await page.locator("#play").click();
    assert.ok(await video.evaluate(v => v.paused && v.muted));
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
      const v = document.querySelector("video");
      return v.duration === 10 && !v.paused && v.currentTime > 160/24;
    });
    await page.locator("#screen").click();
    await seek.fill("184");
    await frame(184);
    assert.equal(await page.locator("#addition").isVisible(), false);
    assert.equal(await page.locator("#extra").isVisible(), false);
    const compare = page.locator("#compare");
    const sound = page.locator("#sound");
    await compare.click();
    await page.waitForFunction(() => {
      const v = document.querySelector("video");
      return !v.paused && !v.muted && v.currentTime > 160/24 && v.webkitAudioDecodedByteCount > 0;
    });
    assert.match(await compare.textContent(), /1 \/ 2/);
    await page.locator("#play").click();
    assert.ok(await video.evaluate(v => v.paused && v.currentTime < 184/24));
    assert.equal(await sound.getAttribute("aria-pressed"),"true");
    await sound.click();
    assert.ok(await video.evaluate(v => v.muted));
    await page.locator("#screen").click();
    if (width === 390) {
      // Muting the first part must carry over to the second.
      await page.waitForFunction(() => {
        const v = document.querySelector("video");
        return v.duration === 12 && !v.paused && v.currentTime > 160/24;
      });
      assert.ok(await video.evaluate(v => v.muted));
    }
    await sound.click();
    await page.waitForFunction(() => {
      const v = document.querySelector("video");
      return v.duration === 12 && !v.paused && !v.muted && v.webkitAudioDecodedByteCount > 0;
    });
    assert.match(await compare.textContent(), /2 \/ 2/);
    await page.locator("#extra").waitFor();
    await snapshot("listen");
    if (width === 320) {
      await page.waitForFunction(() => document.querySelector("video").ended);
    } else {
      await compare.click();
    }
    assert.ok(await video.evaluate(v => v.paused));
    assert.doesNotMatch(await compare.textContent(), /\/ 2/);
    if (width === 390) await compare.tap();
    else await compare.click();
    await page.locator("#original").click();
    assert.doesNotMatch(await compare.textContent(), /\/ 2/);
    await seek.fill("239");
    await frame(239);
    await page.locator("#play").click();
    await page.waitForFunction(() => document.querySelector("video").ended);
    assert.ok(await video.evaluate(v => v.paused && v.duration === 10));
    assert.equal(await page.locator("#problem").isVisible(), false);
    await page.close();
    console.log("Compared both renders, decoded audio and switched languages at", width, "px.");
  }
  assert.deepEqual(issues, []);
} finally {
  await browser.close();
}
