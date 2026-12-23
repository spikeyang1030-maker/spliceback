// Recover a half-size export offline and download projects for verify_size.py.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { unzipSync, zipSync } from "fflate";
import { chromium } from "playwright-core";

const root = resolve(process.argv[2] || ".cache/size");
const { sources, cuts, fps } = JSON.parse(await readFile(new URL("../demo/manifest.json", import.meta.url), "utf8"));
const last = cuts.at(-1);
const browser = await chromium.launch({ channel: "chrome", headless: true });
const issues = [];
try {
  const page = await browser.newPage({ locale: "en-US", offline: true });
  page.on("pageerror", e => issues.push(e.message));
  page.on("request", r => { if (/^https?:/.test(r.url())) issues.push(r.url()); });
  const option = page.locator("#originalSize");
  async function ready() {
    await page.waitForFunction(() => ["ready", "error"].includes(document.body.dataset.state));
    assert.equal(await page.getAttribute("body", "data-state"), "ready", await page.textContent("#error"));
  }
  async function open(format) {
    await page.click("#export");
    assert.equal(await option.isChecked(), false, "Opening a new export should reset original size");
    await page.selectOption("#format", format);
  }
  async function save(name) {
    const [file] = await Promise.all([page.waitForEvent("download"), page.click("#save")]);
    if (name) await file.saveAs(join(root, name));
    return readFile(await file.path(), "utf8");
  }
  async function unavailable() {
    assert.ok(await option.isHidden() && await option.isDisabled() && !(await option.isChecked()));
  }
  async function available(linked) {
    const note = await page.innerText("#sizeNote");
    assert.ok(await option.isVisible() && await option.isEnabled(), note);
    assert.match(note, /320×180 → 640×360/);
    for (const count of [linked, last.end - linked]) {
      assert.ok(note.includes(`${count} frames (${(count / fps).toFixed(2)} s)`), note);
    }
  }

  await page.goto(new URL("../dist/SpliceBack.html", import.meta.url).href);
  await ready();
  await open("mlt");
  await unavailable(); // The built-in sample is already at original size.
  await page.click("#output .close");
  await page.click("#open");
  await page.setInputFiles("#refFile", join(root, "proxy.mp4"));
  await page.setInputFiles("#srcFiles", sources.filter(name => name !== last.source).map(name => join(root, name)));
  await page.click("#start");
  await ready();
  assert.ok(await page.isVisible("#pending"));
  await page.setViewportSize({ width: 320, height: 670 });
  await open("mlt");
  await available(last.start);
  assert.ok(await page.locator("#output").evaluate(d => d.scrollWidth <= d.clientWidth));
  await option.check();
  await page.selectOption("#format", "xml");
  await unavailable();
  await page.click("#output .close");

  await page.setViewportSize({ width: 1280, height: 720 });
  await page.click("#open");
  await page.setInputFiles("#srcFiles", join(root, last.source));
  await page.click("#start");
  await ready();

  for (const format of ["mlt", "xml"]) {
    await open(format);
    await available(last.end);
    const initial = await save("default." + format);
    await open(format);
    await option.check();
    await option.uncheck();
    assert.equal(await save(), initial);
    await open(format);
    await option.check();
    if (format === "mlt") await page.check("#mix");
    await save("original." + format);
    await open(format);
    await option.check();
    await page.selectOption("#format", format === "mlt" ? "otio" : "csv");
    await unavailable();
    await page.click("#output .close");
  }

  // Keep the last shot. Only MLT may mix the two resolutions at original size.
  await page.locator("#shots tr").last().locator("button").click();
  await page.selectOption("#choice", { label: "Use the finished export" });
  await page.click("#apply");
  await open("mlt");
  await available(last.start);
  await option.check();
  await page.check("#mix");
  await save("kept.mlt");
  await open("mlt");
  await option.check();
  await page.selectOption("#format", "xml");
  await unavailable();
  await save("kept.xml");
  await page.click("#undo");
  await open("xml");
  await available(last.end);
  await option.check();
  assert.equal(await save(), await readFile(join(root, "original.xml"), "utf8"));
  assert.deepEqual(issues, []);
  if (process.argv.includes("--pack")) {
    // Add the low-resolution exercise to the existing example. Both edits
    // use the same three source files, so there is no second copy of them.
    const example = new URL("../dist/SpliceBack-example.zip", import.meta.url);
    const files = unzipSync(await readFile(example));
    for (const source of sources) {
      assert.ok((await readFile(join(root, source))).equals(files[source]));
    }
    files["proxy.mp4"] = await readFile(join(root, "proxy.mp4"));
    for (const ext of ["mlt", "xml"]) {
      files["restored." + ext] = await readFile(join(root, "original." + ext));
    }
    await writeFile(example, zipSync(files, { level:0, mtime:new Date(2026,0,1) }));
  }
  console.log("Verified original size, opt-out, format changes, missing and kept shots and undo.");
} finally {
  await browser.close();
}
