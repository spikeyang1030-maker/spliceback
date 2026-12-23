// Run after scripts/field/review.py. Only the three media files enter the app.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { unzipSync } from "fflate";
import { chromium } from "playwright-core";

const root = resolve(".cache/review-exercise");
const data = unzipSync(await readFile(process.argv[2] ?? resolve(root, "SpliceBack-Review.zip")));
const editor = pathToFileURL(resolve(process.argv[3] ?? "dist/SpliceBack.html")).href;
const cut = pathToFileURL(resolve(process.argv[4] ?? "dist/SpliceBack-Cut.html")).href;
const original = ["clock.mp4", "turbines.mp4"];
const movie = "finished.mp4";
const file = name => resolve(root, "exercise", name);
await mkdir(file(""), {recursive:true});
for (const name of [movie, ...original]) await writeFile(file(name), data[name]);
const browser = await chromium.launch({channel:"chrome"});
try {
  const p = await browser.newPage({offline:true, locale:"en-US", viewport:{width:1366,height:768}});
  p.setDefaultTimeout(90000);
  const ready = () => p.waitForSelector('body[data-state="ready"]');
  await p.goto(editor);
  await ready();
  await p.click("#open");
  await p.setInputFiles("#refFile", file(movie));
  await p.setInputFiles("#srcFiles", original.map(file));
  await p.click("#start");
  await ready();
  await p.locator("#shots button").first().click();
  const expected = [227, 248, 159, 104, 121];
  for (const [i, frame] of expected.entries()) {
    assert.equal(await p.inputValue("#frame"), String(frame));
    assert.equal(await p.textContent("#reviewTitle"), "Review shot " + (i + 1));
    const next = i < expected.length - 1;
    assert.equal(await p.isVisible("#applyNext"), next);
    await p.click(next ? "#applyNext" : "#apply");
  }
  await p.click("#saveSession");
  const [session] = await Promise.all([p.waitForEvent("download"), p.click("#saveProgress")]);
  const json = await readFile(await session.path());
  const {edit} = JSON.parse(json.toString());
  const names = new Map(edit.sources.map(c => [c.id, c.name]));
  assert.equal(edit.segments.length, 5);
  let count = 0;
  for (const s of edit.segments) {
    assert.equal(s.status,"matched");
    assert.equal(s.start,count);
    for (let t = s.start; t < s.end; t++) {
      const name = t >= 48 && t < 128 ? original[0] : original[1];
      assert.equal(names.get(s.match.sourceId), name);
      assert.equal(s.match.sourceStart + t - s.start, t < 48 ? t + 227 : t < 128 ? t + 111 : t - 24);
      count++;
    }
  }
  assert.equal(count,192);
  // Stay on the same page with exactly the same file objects.
  await p.click("#goCut");
  await p.waitForSelector("#desk");
  assert.equal(p.url(), editor);
  await p.locator("#shots button").nth(2).click();
  await p.click("#bring");
  assert.equal(await p.inputValue("#in"),"111");
  await p.click("#saveSession");
  const [trimmed] = await Promise.all([p.waitForEvent("download"), p.click("#saveProgress")]);
  const progress = await readFile(await trimmed.path());
  const checkpoint = JSON.parse(progress.toString());
  assert.equal(checkpoint.version,2);
  assert.equal(checkpoint.frame,48);
  assert.deepEqual(checkpoint.trims[2],{before:48,after:0});
  assert.deepEqual(checkpoint.edit,edit);

  // Resume from the other entry point after closing the tab, with sources
  // in reverse order. Do not adjust a second time before rendering.
  await p.close();
  const resumed = await browser.newPage({offline:true,locale:"zh-CN"});
  await resumed.goto(cut);
  await resumed.waitForSelector("#desk");
  await resumed.click("#open");
  await resumed.setInputFiles("#finished", file(movie));
  await resumed.setInputFiles("#takes", original.map(file).reverse());
  await resumed.setInputFiles("#session",{name:"review.json",mimeType:"application/json",buffer:progress});
  await resumed.click("#pick .primary");
  await resumed.waitForSelector("#busy",{state:"hidden"});
  assert.equal(await resumed.inputValue("#in"),"111");
  assert.ok(await resumed.isHidden("#changed"));
  await resumed.click("#render");
  const [result] = await Promise.all([resumed.waitForEvent("download"), resumed.click("#download")]);
  await result.saveAs(resolve(root,"extended.mp4"));
  console.log("Confirmed five suggestions covering 192 frames. Extended the clock by 48 frames and rendered after reopening.");
} finally {
  await browser.close();
}
