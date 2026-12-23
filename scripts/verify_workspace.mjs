// Exercise both offline entry points with the bundled ten-second demo only.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const file = name => fileURLToPath(new URL("../demo/" + name, import.meta.url));
const { reference, sources, cuts, fps } = JSON.parse(await readFile(file("manifest.json"), "utf8"));
const last = cuts.at(-1);
const replacement = cuts[0].source;
const issues = [];

async function view(page, cut, lang = "en", count = cuts.length) {
  await page.locator(cut ? "#desk" : "#workspace").waitFor();
  assert.equal(await page.locator("html").getAttribute("lang"), lang);
  assert.equal(await page.locator("#lang").textContent(), lang === "en" ? "中文" : "EN");
  assert.equal(/\p{Script=Han}/u.test(await page.locator("h1").textContent()), lang === "zh-CN");
  assert.equal(await page.locator("#shots button").count(), count);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
}

async function frame(page, selector, n, name) {
  await page.waitForFunction(([id, pos, fps]) => {
    const v = document.querySelector(id);
    return v.readyState >= 2 && v.paused && !v.seeking && Math.floor(v.currentTime * fps) === pos;
  }, [selector, n, fps]);
  if (name) {
    assert.ok(await page.locator(selector).evaluate((video, name) =>
      window.pickedFiles.has(name) && window.videoFiles.get(video.src) === window.pickedFiles.get(name), name),
      selector + " must use the original File for " + name);
  }
}

async function roundTrip(page, fromCut) {
  await view(page, fromCut);
  if (fromCut) {
    await page.click("#goEdit");
    await view(page, false);
    assert.equal(await page.inputValue("#playhead"), String(last.start));
  }
  const shot = cuts[2];
  await page.locator("#strip button").nth(2).click();
  await page.click("#lang");
  await page.click("#goCut");
  await view(page, true, "zh-CN");
  assert.equal(await page.locator(".tile").nth(2).getAttribute("aria-pressed"), "true");
  await page.click("#inMinus");
  await page.click("#outPlus");
  await page.click("#lang");
  await page.click("#goEdit");
  await view(page, false);
  await frame(page, "#ref", shot.start);
  await frame(page, "#source", shot.sourceStart);
  const inactive = await page.locator("#ref").elementHandle();
  await page.click("#goCut");
  await view(page, true);
  assert.equal(await page.inputValue("#in"), String(shot.sourceStart - 1));
  assert.equal(await page.inputValue("#out"), String(shot.sourceStart + shot.end - shot.start + 1));
  await page.click("#reset");

  // After repeated swaps only the active view should receive shortcuts.
  await frame(page, "#picture", shot.sourceStart);
  await page.click("h1");
  await page.keyboard.press("Space");
  await page.waitForFunction(() => !document.querySelector("#picture").paused);
  assert.ok(await inactive.evaluate(video => video.paused), "Space also started the inactive player");
  await page.keyboard.press("Space");
  assert.ok(await page.locator("#picture").evaluate(video => video.paused));
  await page.click("#goEdit");
  await view(page, false);
  await page.click("h1");
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.inputValue("#playhead"), String(shot.start + 1));
  if (fromCut) {
    await page.click("#goCut");
    await view(page, true);
  }
}

async function blocked(page) {
  assert.ok(await page.isHidden("#goCut") || await page.isDisabled("#goCut"),
    "A shot using the finished movie cannot enter Cut");
}

async function replace(page, selector, accept) {
  let type;
  page.once("dialog", dialog => {
    type = dialog.type();
    return accept ? dialog.accept() : dialog.dismiss();
  });
  await page.click(selector);
  assert.equal(type, "confirm", selector + " must ask before replacing unsaved changes");
}

async function pendingReview(page) {
  await page.locator("#reviewHere").waitFor();
  const retained = await page.textContent("#retained");
  assert.match(retained, /demo/);
  const start = Number(await page.inputValue("#in"));
  await page.click("#inMinus");
  await replace(page, "#reviewHere", false);
  assert.equal(await page.inputValue("#in"), String(start - 1));
  await page.click("#goEdit");
  await view(page, false);
  assert.ok(await page.isHidden("#pending"));
  await page.click("#goCut");
  await view(page, true);
  assert.equal(await page.inputValue("#in"), String(start - 1));
  assert.ok(await page.isVisible("#reviewHere"));
  assert.equal(await page.textContent("#retained"), retained);
  await replace(page, "#reviewHere", true);
}

async function importFiles(page, fromCut) {
  await page.click("#open");
  if (fromCut) {
    await page.setInputFiles("#finished", file(reference));
    await page.setInputFiles("#takes", sources.filter(name => name !== last.source).map(file));
    await page.click("#pick .primary");
    await pendingReview(page);
    await view(page, false);
    await frame(page, "#ref", last.start, reference);
    await blocked(page);
    if (!await page.isVisible("#review")) await page.click("#pending");
    await page.selectOption("#choice", { label: "Use the finished export" });
    await page.click("#apply");
    assert.ok(await page.isHidden("#pending"));
    await blocked(page);
  } else {
    await page.setInputFiles("#refFile", file(reference));
    await page.setInputFiles("#srcFiles", [...sources].reverse().map(file));
    await page.click("#start");
    await view(page, false);
  }
  assert.equal(await page.textContent("#title"), reference);
  await page.locator("#shots button").last().click();
  await page.selectOption("#choice", { label: replacement });
  await page.fill("#frame", "31");
  await page.click("#apply");
  await frame(page, "#source", 31, replacement);
  await page.click("#goCut");
  await view(page, true);
  await frame(page, "#picture", 31, replacement);
  assert.equal(await page.inputValue("#out"), String(31 + last.end - last.start));
  assert.ok(await page.isHidden("#problem"));
  await page.click("#goEdit");
  await view(page, false);
  await page.click("#undo");
  await frame(page, "#source", fromCut ? last.start : last.sourceStart, fromCut ? reference : last.source);
  if (fromCut) {
    await blocked(page);
    await page.click("#undo");
    assert.ok(await page.isVisible("#pending"));
  }
  assert.ok(await page.isDisabled("#undo"));
}

const unexpectedDownload = () => issues.push("unexpected download");
async function save(page, frame) {
  await page.click("#saveSession");
  page.off("download", unexpectedDownload);
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#saveProgress")]);
  page.on("download", unexpectedDownload);
  const buffer = await readFile(await download.path());
  assert.equal(JSON.parse(buffer).frame, frame);
  return { name: download.suggestedFilename(), mimeType: "application/json", buffer };
}

async function restoreSplit(page) {
  const position = last.start + 2;
  await page.click("#next");
  await page.click("#next");
  await page.click("#split");
  await save(page, position);
  await page.click("#goCut");
  await view(page, true, "en", cuts.length + 1);
  const project = await save(page, position);
  await page.locator(".tile").first().click();
  await page.click("#inMinus");
  await page.click("#open");
  await page.setInputFiles("#finished", file(reference));
  await page.setInputFiles("#takes", sources.map(file));
  await page.setInputFiles("#session", project);
  await replace(page, "#pick .primary", false);
  assert.ok(await page.isVisible("#files"));
  assert.equal(await page.locator("#session").evaluate(input => input.files[0]?.name), project.name);
  // Retry without reselecting anything. A fresh detection would lose the split.
  await replace(page, "#pick .primary", true);
  await view(page, true, "en", cuts.length + 1);
  assert.ok(await page.isHidden("#problem"));
  assert.equal(await page.inputValue("#session"), "");
  assert.equal(await page.locator(".tile").last().getAttribute("aria-pressed"), "true");
  await frame(page, "#picture", last.sourceStart + 2, last.source);
  await page.click("#goEdit");
  await view(page, false, "en", cuts.length + 1);
  assert.equal(await page.inputValue("#playhead"), String(position));
}

const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const [width, fromCut] of [[1366, false], [390, true]]) {
    const page = await browser.newPage({ offline: true, locale: "en-US", hasTouch: width < 600,
      viewport: { width, height: width < 600 ? 844 : 768 } });
    const entry = fromCut ? "SpliceBack-Cut.html" : "SpliceBack.html";
    page.on("pageerror", error => issues.push(error.message));
    page.on("request", req => { if (!/^(file|blob|data):/.test(req.url())) issues.push(req.url()); });
    await page.goto(pathToFileURL(resolve(process.argv[2] || "dist", entry)).href);
    page.on("download", unexpectedDownload);
    for (const event of ["framenavigated", "popup", "filechooser"])
      page.on(event, () => issues.push(event));
    // Observe the actual File objects before the app clears its pickers.
    await page.evaluate(() => {
      window.pickedFiles = new Map();
      window.videoFiles = new Map();
      document.addEventListener("change", e => {
        for (const file of e.target.files ?? []) window.pickedFiles.set(file.name, file);
      }, true);
      const create = URL.createObjectURL.bind(URL);
      URL.createObjectURL = blob => {
        const url = create(blob);
        if (blob instanceof File) window.videoFiles.set(url, blob);
        return url;
      };
    });
    await roundTrip(page, fromCut);
    await importFiles(page, fromCut);
    if (!fromCut) await restoreSplit(page);
    assert.deepEqual(issues, []);
    await page.close();
    console.log(entry, width + "px passed offline switching, trims, media reuse, undo and",
      fromCut ? "retained project review." : "saved split recovery.");
  }
} finally {
  await browser.close();
}
