// Run against the built app in installed Chrome. All file changes stay in RAM.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import { unzipSync } from "fflate";

const html = new URL("../dist/SpliceBack.html", import.meta.url);
const demo = name => readFile(new URL("../demo/" + name, import.meta.url));
const { fps, cuts } = JSON.parse(await demo("manifest.json"));
const shot = cuts[1];
const playhead = shot.start + 1;
const manualIn = 7;

async function state(page, expected = "ready") {
  await page.waitForFunction(() => ["ready", "error"].includes(document.body.dataset.state), null, {
    timeout: 120_000,
  });
  const actual = await page.getAttribute("body", "data-state");
  assert.equal(actual, expected, await page.textContent("#error"));
}

async function download(page, button) {
  const [file] = await Promise.all([page.waitForEvent("download"), page.click(button)]);
  return { name: file.suggestedFilename(), data: JSON.parse(await readFile(await file.path(), "utf8")) };
}

async function save(page) {
  await page.click("#saveSession");
  const { name, data } = await download(page, "#saveProgress");
  assert.ok(name.endsWith(".spliceback.json"));
  assert.equal(data.frame, playhead);
  assert.equal(data.edit.segments[1].match.sourceStart, manualIn);
  assert.equal(data.edit.segments[1].match.manual, true);
  return data;
}

async function open(page, saved) {
  await page.click("#open");
  await page.click("#resume");
  await page.setInputFiles("#sessionFile", {
    name: "Renamed project 进度.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(saved)),
  });
  await page.locator("#mediaDrop").waitFor();
  assert.equal(await page.locator("#assetList > div").count(), saved.fingerprints.length);
}

async function restore(page, button, expected = "ready") {
  await page.click(button);
  await page.locator("#projectFile").waitFor({ state: "hidden" });
  await state(page, expected);
}

async function checkReview(page, sourceName) {
  assert.equal(Number(await page.inputValue("#playhead")), playhead);
  assert.equal(await page.textContent("#sourceName"), sourceName);
  assert.ok(await page.isDisabled("#undo"));
  await page.waitForFunction(() => ["ref", "source"].every(id => {
    const video = document.getElementById(id);
    return video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && !video.seeking;
  }));
  for (const [id, frame] of [["ref", playhead], ["source", manualIn + 1]]) {
    assert.equal(Math.floor(await page.locator("#" + id).evaluate(v => v.currentTime) * fps), frame);
  }
  await page.click("#export");
  await page.selectOption("#format", "otio");
  const { data } = await download(page, "#save");
  const clip = data.tracks.children[0].children[1];
  assert.equal(clip.media_references[clip.active_media_reference_key].target_url, encodeURIComponent(sourceName));
  assert.equal(clip.source_range.start_time.value, manualIn);
  assert.equal(clip.metadata.spliceback.manual, true);
}

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const context = await browser.newContext({ locale: "en-US", offline: true, acceptDownloads: true });
  const issues = [];
  context.on("request", req => { if (/^https?:/i.test(req.url())) issues.push(req.url()); });
  const page = await context.newPage();
  page.on("pageerror", error => issues.push(error.message));
  await page.goto(html.href);
  await state(page);
  assert.equal(await page.getAttribute("html", "lang"), "en");
  const last = page.locator("#shots tr").last().locator("button");
  await last.click();
  await page.selectOption("#choice", { label: "Use the finished export" });
  await page.click("#apply");
  assert.match(await page.textContent("#sourceName"), /Kept export · reference.mp4/);
  assert.ok(await page.isDisabled("#handle"));
  assert.ok(await page.isDisabled("#scan"));
  assert.ok(await page.isHidden("#pending"));
  await page.locator("#shots tr").nth(1).locator("button").click();
  await page.fill("#frame", String(manualIn));
  await page.click("#apply");
  await page.click("#next");
  const saved = await save(page);

  await page.reload();
  await state(page);
  assert.equal(await page.inputValue("#playhead"), "0");
  await page.click("#lang");
  assert.equal(await page.getAttribute("html", "lang"), "zh-CN");
  await open(page, saved);
  await restore(page, "#reopenSample");
  await checkReview(page, shot.source);
  assert.deepEqual(await save(page), saved);
  await last.click();
  assert.equal(await page.textContent("#choice option:checked"), "沿用成片");
  assert.ok(await page.isDisabled("#diff"));
  assert.equal(await page.locator("#source").evaluate(v => v.src), await page.locator("#ref").evaluate(v => v.src));
  await page.selectOption("#choice", { index: 0 });
  assert.equal(await page.inputValue("#frame"), String(cuts.at(-1).sourceStart));
  await page.click("#apply");
  assert.equal(await page.textContent("#sourceName"), cuts.at(-1).source);
  await page.click("#undo");
  assert.match(await page.textContent("#sourceName"), /已沿用成片/);
  assert.ok(await page.isHidden("#changed"));
  console.log("Verified manual and kept shots, reload and relinking across languages.");

  const clips = [saved.edit.reference, ...saved.edit.sources];
  const files = await Promise.all(clips.map(async (clip, i) => ({
    name: "新文件 #" + i + ".mp4", mimeType: "video/mp4", buffer: await demo(clip.name),
  })));
  const wrong = { ...files[0], buffer: Buffer.from(files[0].buffer) };
  wrong.buffer[Math.floor(wrong.buffer.length / 2)] ^= 1;
  await open(page, saved);
  const others = files.slice(1).reverse();
  await page.setInputFiles("#relinkMedia", [...others, files[1]]);
  await page.click("#restore");
  await page.locator("#sessionError").filter({ hasText: /名字|同名/ }).waitFor();
  await page.locator("#selectedMedia button").last().click();
  await page.setInputFiles("#relinkMedia", wrong);
  await page.click("#restore");
  await page.locator("#sessionError").filter({ hasText: /不一致/ }).waitFor();
  await page.locator("#selectedMedia button").last().click();
  await page.setInputFiles("#relinkMedia", files[0]);
  await restore(page, "#restore");
  const current = await save(page);
  const source = files[clips.findIndex(c => c.name === shot.source)];
  await checkReview(page, source.name);
  assert.equal(current.edit.reference.name, files[0].name);
  assert.deepEqual(current.fingerprints, saved.fingerprints);
  assert.deepEqual(current.edit.segments, saved.edit.segments);
  console.log("Verified duplicate and wrong-file retries, renamed media, and relinked OTIO.");

  await page.click("#lang");
  const invalid = structuredClone(saved);
  invalid.edit.sources[0].frameCount++;
  await open(page, invalid);
  await restore(page, "#reopenSample", "error");
  assert.ok((await page.textContent("#error")).includes(files[0].name));
  await checkReview(page, source.name);
  assert.deepEqual(await save(page), current);

  // Leave new files in the picker after a failed import. A subsequent save
  // must still fingerprint the active project, even if names were reused.
  await page.click("#open");
  await page.setInputFiles("#refFile", wrong);
  await page.setInputFiles("#srcFiles", files[1]);
  await page.click("#start");
  await state(page, "error");
  assert.match(await page.textContent("#error"), /unique|duplicate/i);
  assert.deepEqual(await save(page), current);
  // This session comes from the publicly released 0.2.0 HTML. The new
  // sample has an AAC soundtrack and a different fingerprint.
  const legacy = JSON.parse(await readFile(new URL("../tests/fixtures/sample-v020.spliceback.json",import.meta.url), "utf8"));
  await open(page, legacy);
  await restore(page, "#reopenSample");
  await checkReview(page,shot.source);
  assert.ok(await page.isHidden("#listen"));
  assert.deepEqual(await save(page), legacy);
  const [downloaded] = await Promise.all([page.waitForEvent("download"), page.click("#zip")]);
  const files020 = unzipSync(await readFile(await downloaded.path()));
  assert.deepEqual(Buffer.from(files020["reference.mp4"]),await demo("legacy/reference.mp4"));
  await page.click("#export");
  await page.selectOption("#format","mlt");
  assert.ok(await page.isDisabled("#mix") && await page.isHidden("#mix"));
  assert.match(await page.textContent("#mixNote"),/no audio/);
  console.log("Reopened a 0.2.0 sample review and downloaded the original silent media.");
  await context.close();
  assert.deepEqual(issues, []);
  console.log("Verified altered frame counts and failed imports leave the current project intact.");
} finally {
  await browser.close();
}
