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
  await p.goto(cut);
  await p.waitForSelector("#desk");
  await p.click("#open");
  await p.setInputFiles("#finished", file(movie));
  await p.setInputFiles("#takes", original.map(file).reverse());
  await p.setInputFiles("#session",{name:"review.json",mimeType:"application/json",buffer:json});
  await p.click("#pick .primary");
  await p.waitForSelector("#busy",{state:"hidden"});
  await p.locator("#shots button").nth(2).click();
  await p.click("#bring");
  assert.equal(await p.inputValue("#in"),"111");
  await p.click("#render");
  const [result] = await Promise.all([p.waitForEvent("download"), p.click("#download")]);
  await result.saveAs(resolve(root,"extended.mp4"));
  console.log("Confirmed five suggestions covering 192 frames. Reopened the project and extended the clock by 48 frames.");
} finally {
  await browser.close();
}
