// Run after npm run build. Use installed Chrome for the demo's H.264 decoder.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { strToU8, unzipSync, zipSync } from "fflate";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const html = new URL("../dist/SpliceBack.html", import.meta.url);
const { fps, cuts } = JSON.parse(await readFile(new URL("../demo/manifest.json", import.meta.url), "utf8"));

function checkOtio(text) {
  const timeline = JSON.parse(text);
  assert.equal(timeline.global_start_time.value, 0);
  assert.equal(timeline.global_start_time.rate, fps);
  assert.equal(timeline.tracks.children.length, 1);
  const [track] = timeline.tracks.children;
  assert.equal(track.kind, "Video");
  assert.equal(track.children.length, cuts.length);
  let cursor = 0;
  for (const [index, clip] of track.children.entries()) {
    const expected = cuts[index];
    const { start_time, duration } = clip.source_range;
    const media = clip.media_references[clip.active_media_reference_key];
    assert.equal(clip.metadata.spliceback.status, "matched");
    assert.equal(media.target_url, encodeURIComponent(expected.source));
    assert.equal(start_time.rate, fps);
    assert.equal(duration.rate, fps);
    assert.equal(cursor, expected.start);
    assert.equal(start_time.value, expected.sourceStart);
    cursor += duration.value;
    assert.equal(cursor, expected.end);
    assert.equal(start_time.value + duration.value, expected.sourceStart + expected.end - expected.start);
  }
}

async function download(page, format, mix = false) {
  await page.locator("#export").click();
  await page.locator("#format").selectOption(format);
  if (mix) await page.locator("#mix").check();
  const [file] = await Promise.all([page.waitForEvent("download"), page.locator("#save").click()]);
  await page.locator("#format").waitFor({ state: "hidden" });
  assert.ok(file.suggestedFilename().endsWith("." + format), file.suggestedFilename());
  return readFile(await file.path(), "utf8");
}

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const context = await browser.newContext({ locale: "en-US", offline: true, acceptDownloads: true,
    viewport: { width: 1200, height: 812 } });
  const http = [];
  const errors = [];
  context.on("request", request => {
    if (/^https?:/i.test(request.url())) http.push(request.url());
  });
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(html.href);
  await page.waitForFunction(() => ["ready", "error"].includes(document.body.dataset.state), null, {
    timeout: 120_000,
  });
  if (await page.locator("body").getAttribute("data-state") === "error") {
    assert.fail(await page.locator("#error").textContent());
  }
  assert.equal(await page.locator("html").getAttribute("lang"), "en");

  await page.waitForFunction(() => ["ref", "source"].every(id => {
    const video = document.getElementById(id);
    return video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && !video.seeking;
  }));
  const reference = await page.locator("#refTime").textContent();
  const initial = await page.locator("#sourceTime").textContent();
  await page.locator("#handle").click();
  await page.waitForFunction(time => document.querySelector("#sourceTime").textContent !== time, initial);
  assert.equal(await page.locator("#refTime").textContent(), reference);
  await page.locator("#resetShot").click();
  await page.waitForFunction(time => document.querySelector("#sourceTime").textContent === time, initial);
  if (process.argv.includes("--snapshot")) {
    const snap = async name => {
      await page.mouse.move(0,0);
      await page.waitForFunction(() => ["ref","source"].every(id => {
        const v = document.getElementById(id);
        return v.readyState >= 2 && !v.seeking;
      }));
      await page.screenshot({path:fileURLToPath(new URL("../docs/" + name + ".png", import.meta.url))});
    };
    await snap("timeline");
    await page.locator("#strip button").nth(4).click();
    await page.locator("#handle").click();
    await page.locator("#lang").click();
    await snap("before-cut");
    await page.locator("#lang").click();
  }

  const otio = await download(page, "otio");
  checkOtio(otio);
  const mlt = await download(page, "mlt");
  const playlist = await page.evaluate(text => {
    const doc = new DOMParser().parseFromString(text,"application/xml");
    return [...doc.querySelectorAll("playlist#playlist0 > entry")].map(node => {
      const chain = doc.getElementById(node.getAttribute("producer"));
      return [chain.querySelector('[name="resource"]').textContent,
        Number(node.getAttribute("in")), Number(node.getAttribute("out"))];
    });
  }, mlt);
  assert.deepEqual(playlist,cuts.map(c => [c.source,c.sourceStart,c.sourceStart+c.end-c.start-1]));
  const xml = await download(page, "xml");
  const items = await page.evaluate(text => {
    const doc = new DOMParser().parseFromString(text, "application/xml");
    return [...doc.querySelectorAll("xmeml > sequence > media > video > track > clipitem")].map(item =>
      ["start", "end", "in", "out"].map(key => Number(item.querySelector(key).textContent)));
  }, xml);
  assert.deepEqual(items, cuts.map(c => [c.start, c.end, c.sourceStart, c.sourceStart + c.end - c.start]));
  const csv = await download(page, "csv");
  const rows = csv.trim().split(/\r?\n/).slice(1);
  assert.equal(rows.length, cuts.length);
  for (const [i, c] of cuts.entries()) {
    const expected = [c.start, c.end, "matched", '"' + c.source + '"', c.sourceStart, c.sourceStart + c.end - c.start];
    assert.ok(rows[i].startsWith(expected.join(",") + ","), rows[i]);
  }
  if (process.argv.includes("--pack")) {
    const folder = new URL("../dist/", import.meta.url);
    const files = unzipSync(await readFile(new URL("SpliceBack-demo.zip",folder)));
    for (const [ext,text] of Object.entries({mlt, otio, xml, csv})) files["road-trip." + ext] = strToU8(text);
    for (const ext of ["mlt","otio"]) {
      const pair = await download(page,ext,true);
      assert.match(pair, ext === "mlt" ? /shotcut:audio">1/ : /"kind": "Audio"/);
      files["road-trip-mix." + ext] = strToU8(pair);
    }
    const zip = zipSync(files, { level:0, mtime:new Date(2026,0,1) });
    await writeFile(new URL("SpliceBack-example.zip",folder),zip);
  }

  await page.locator("#lang").click();
  await page.locator('html[lang="zh-CN"] body[data-state="ready"]').waitFor();
  assert.match(await page.locator("h1").textContent(), /\p{Script=Han}/u);
  await context.close();
  assert.deepEqual(errors, [], "Uncaught page errors");
  assert.deepEqual(http, [], "Unexpected HTTP requests");
  console.log(`Chrome ${browser.version()} verified ${cuts.length} shots, 4 exports, source preview and Chinese UI offline.`);
} finally {
  await browser.close();
}
