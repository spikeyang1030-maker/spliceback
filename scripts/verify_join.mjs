// node scripts/verify_join.mjs <clock fixture directory> [SpliceBack.html] [--clock]
// finished.mp4 is a re-encode of clock.mp4 frames [294,374) at 24 fps.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const [dir, html] = process.argv.slice(2).filter(v=>v!=="--clock");
assert.ok(dir, "Provide the directory containing finished.mp4 and clock.mp4");
const editor = html ? pathToFileURL(resolve(html)) : new URL("../dist/SpliceBack.html", import.meta.url);
const finished = resolve(dir, "finished.mp4"), clock = resolve(dir, "clock.mp4");
const split = [["finished.mp4", 0, 37, "ambiguous"], ["finished.mp4", 37, 43, "ambiguous"]];
const joined = [["clock.mp4", 294, 80, "matched"]];

const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({ offline: true, locale: "en-US", acceptDownloads: true });
  const issues = [];
  page.on("pageerror", e => issues.push(e.message));
  page.on("request", r => { if (/^https?:/i.test(r.url())) issues.push(r.url()); });

  async function ready() {
    await page.waitForSelector('body[data-state="ready"], body[data-state="error"]', { timeout: 120_000 });
    assert.equal(await page.getAttribute("body", "data-state"), "ready", await page.textContent("#error"));
  }
  async function download(button) {
    const [file] = await Promise.all([page.waitForEvent("download"), page.click(button)]);
    return readFile(await file.path());
  }
  async function timeline(expected) {
    assert.equal(await page.locator("#shots tr").count(), expected.length);
    await page.click("#export");
    await page.selectOption("#format", "otio");
    const [track] = JSON.parse(await download("#save")).tracks.children;
    assert.equal(track.kind, "Video");
    assert.deepEqual(track.children.map(clip => {
      const { start_time, duration } = clip.source_range;
      assert.equal(start_time.rate, 24);
      assert.equal(duration.rate, 24);
      const media = clip.media_references[clip.active_media_reference_key];
      return [media.target_url, start_time.value, duration.value, clip.metadata.spliceback.status];
    }), expected);
  }
  async function preview(frame) {
    assert.equal(await page.textContent("#joinFrame"), `Edit ${frame} · Source ${294 + frame}`);
    await page.waitForFunction(() => ["first", "take"].every(id => {
      const v = document.getElementById(id);
      return !v.seeking && v.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
    }));
    const frames = await page.locator("#first, #take").evaluateAll(videos => videos.map(v => Math.floor(v.currentTime * 24)));
    assert.deepEqual(frames, [frame, 294 + frame]);
  }

  await page.goto(editor.href);
  await ready();
  await page.click("#open");
  await page.setInputFiles("#refFile", finished);
  await page.setInputFiles("#srcFiles", clock);
  await page.click("#start");
  await ready();
  await timeline(split);

  await page.click("#joins");
  assert.equal(await page.textContent("#joinSource"), "clock.mp4");
  assert.equal(await page.textContent("#joinRange"), "Source frames [294, 374)");
  await preview(37);
  await page.click("#joinLeft");
  await preview(36);
  await page.click("#joinRight");
  await preview(37);
  await page.press("#probe", "End");
  await preview(79);
  assert.ok(await page.isDisabled("#joinRight"));
  await page.click("#seams button");
  await preview(37);
  await page.keyboard.press("Escape");
  assert.ok(await page.isDisabled("#undo"));
  await timeline(split);

  // Returning from a group comparison must preserve the second shot's own probe and in point.
  await page.locator("#shots tr button").nth(1).click();
  await page.fill("#frame", "332");
  await page.press("#probe", "End");
  await page.click("#showJoin");
  await preview(37);
  await page.click("#single");
  assert.equal(await page.inputValue("#probe"), "42");
  assert.equal(await page.inputValue("#frame"), "332");
  await page.click("#apply");
  assert.ok(await page.isHidden("#joins"));
  await timeline([split[0], ["clock.mp4", 332, 43, "matched"]]);
  await page.click("#undo");
  await page.click("#joins");
  await page.click("#joinConfirm");
  assert.ok(await page.isEnabled("#goCut"));
  await timeline(joined);
  await page.click("#undo");
  assert.ok(await page.isVisible("#joins"));
  assert.ok(await page.isDisabled("#goCut"));
  await timeline(split);

  await page.click("#saveSession");
  const buffer = await download("#saveProgress");
  await page.reload();
  await ready();
  await page.click("#open");
  await page.click("#resume");
  await page.setInputFiles("#sessionFile", { name: "saved.spliceback.json", mimeType: "application/json", buffer });
  await page.waitForSelector("#mediaDrop");
  await page.setInputFiles("#relinkMedia", [clock, finished]);
  await page.click("#restore");
  await page.waitForSelector("#projectFile", { state: "hidden" });
  await ready();
  assert.ok(await page.isHidden("#joins"));
  await timeline(split);
  // A fresh manual split invalidates the group until undone.
  await page.click("#next");
  await page.click("#split");
  assert.ok(await page.isHidden("#findJoins"));
  await page.click("#undo");
  await page.click("#findJoins");
  await ready();
  await preview(37);
  assert.ok(await page.isDisabled("#undo"));
  assert.ok(await page.isHidden("#changed"));
  await page.click("#joinConfirm");
  await timeline(joined);
  if (process.argv.includes("--clock")) {
    const url = new URL("../dist/SpliceBack-Clock.html#zh", import.meta.url);
    await page.goto(url.href);
    await ready();
    assert.equal(await page.getAttribute("html","lang"),"zh-CN");
    await page.setViewportSize({width:320,height:640});
    await page.click("#joins");
    assert.ok(await page.locator("#review").evaluate(d=>d.scrollWidth===d.clientWidth));
    await page.click("#joinConfirm");
    await page.click("#lang");
    await timeline(joined);
    await page.click("#saveSession");
    assert.match(await page.textContent("#sampleHint"),/SpliceBack-Clock\.html/);
    await download("#saveProgress");
    await page.click("#goCut");
    await page.waitForSelector("#desk");
    await page.click("#bring");
    assert.equal(await page.inputValue("#in"),"246");
    await page.click("#render");
    const movie = await download("#download");
    assert.ok(movie.length>0);
    await page.waitForFunction(()=>document.querySelector("#result").duration>0);
    const duration = await page.locator("#result").evaluate(v=>v.duration);
    assert.ok(Math.abs(duration - 128/24)<0.01);
    page.once("dialog",dialog=>dialog.accept());
    await page.click("#demo");
    await page.waitForSelector("#joins");
    await timeline(split);
    console.log("Verified the embedded clock, 48-frame extension, MP4 duration and demo restart.");
  }
  assert.deepEqual(issues, []);
  console.log("Verified frame-by-frame comparison, cancel, separate review, join, undo, reopen, rescan and OTIO ranges.");
} finally {
  await browser.close();
}
