// Run from field/measure_tracking.py. Only MP4s go to the offline page.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const file = name => resolve(process.argv[2], name);
const {cuts,xByFrame} = JSON.parse(await readFile(file("truth.json"), "utf8"));
const names = ["forest.mp4","ocean.mp4","takeoff.mp4"];
const format = c => [c.width,c.height,c.fps,c.frameCount];

function score(edit, sources) {
  assert.equal(edit.portrait, true);
  assert.deepEqual(format(edit.reference), [1080,1920,30,300]);
  assert.deepEqual(edit.sources.map(s => s.name).sort(), sources);
  for (const s of edit.sources) assert.deepEqual(format(s), [1920,1080,30,150]);
  const totals = {hit:0, miss:0, wrong:0, absentUnlinked:0, absentWrong:0, ambiguousUnlinked:0, ambiguousLinked:0, maxAbsX:null};
  const frames = [];
  for (const {start,end,match,status} of edit.segments) {
    assert.equal(start, frames.length);
    assert.ok(Number.isInteger(end) && end > start && end <= edit.reference.frameCount);
    assert.equal(status === "matched", match !== null);
    const take = match && edit.sources.find(s => s.id === match.sourceId);
    if (match) {
      assert.ok(take && Number.isInteger(match.sourceStart) && match.sourceStart >= 0);
      assert.ok(match.sourceStart + end - start <= take.frameCount);
      if (match.cropPath) assert.equal(match.cropPath.length, end-start);
    }
    for (let i=start; i<end; i++) {
      const cut = cuts.find(c => c.start <= i && i < c.end);
      const sourceFrame = match && match.sourceStart + i - start;
      const x = match && (match.cropPath?.[i-start] ?? match.cropX);
      if (match) assert.ok(Number.isInteger(x) && x >= 0 && x <= 1920-606);
      let result, dx = null;
      if (!sources.includes(cut.source)) result = match ? "absentWrong" : "absentUnlinked";
      else if (cut.source === "forest.mp4" && sources.includes("forest-shift.mp4")) {
        result = match ? "ambiguousLinked" : "ambiguousUnlinked";
      }
      else if (!match) result = "miss";
      else if (take.name !== cut.source || sourceFrame !== cut.sourceStart + i - cut.start) result = "wrong";
      else {
        result = "hit";
        dx = x - xByFrame[i];
        totals.maxAbsX = Math.max(totals.maxAbsX ?? 0, Math.abs(dx));
      }
      totals[result]++;
      frames.push({frame:i, result, source:take?.name ?? null, sourceFrame, x, dx});
    }
  }
  assert.equal(frames.length, xByFrame.length);
  return {totals,frames};
}

async function measure(browser, run, sources) {
  const page = await browser.newPage({offline:true, locale:"en-US"});
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("request", r => { if (/^https?:/i.test(r.url())) errors.push(r.url()); });
  await page.goto(pathToFileURL(resolve("dist/SpliceBack.html")).href);
  await page.waitForSelector('body[data-state="ready"]');
  await page.click("#open");
  await page.setInputFiles("#refFile", file("edit.mp4"));
  await page.setInputFiles("#srcFiles", sources.map(file));
  await page.check("#portrait");
  await page.click("#start");
  await page.waitForSelector('body:is([data-state="ready"],[data-state="error"])');
  assert.equal(await page.getAttribute("body","data-state"), "ready", await page.textContent("#error"));

  async function save(stage) {
    await page.click("#saveSession");
    const [download] = await Promise.all([page.waitForEvent("download"), page.click("#saveProgress")]);
    const path = file(run+"-"+stage+".spliceback.json");
    await download.saveAs(path);
    return JSON.parse(await readFile(path, "utf8")).edit;
  }

  let edit = await save("before");
  let suggestions = 0;
  if (edit.segments.some(s => !s.match)) {
    await page.click("#findMotion");
    await page.waitForFunction(() => document.getElementById("fillBar").hidden);
    assert.equal(await page.textContent("#fillError"), "");
    const choices = page.locator("#fillList input");
    suggestions = await choices.count();
    assert.equal(await page.locator("#fillList input:checked").count(), 0);
    if (suggestions) {
      assert.ok(await page.isDisabled("#fillApply"));
      for (let i=0; i<suggestions; i++) await choices.nth(i).check();
      await page.click("#fillApply");
      await page.waitForSelector("#playhead:focus");
      await page.keyboard.press("Space");
      edit = await save("applied");
      assert.ok(edit.segments.some(s => s.match?.cropPath));
    }
  }
  assert.deepEqual(errors, []);
  await page.close();
  const {totals,frames} = score(edit, sources);
  await writeFile(file(run+"-scores.json"), JSON.stringify({suggestions,totals,frames}, null, 2)+"\n");
  console.log(run, suggestions, "suggestions", totals);
}

const browser = await chromium.launch({channel:"chrome"});
try {
  console.log("Chrome", browser.version());
  await measure(browser, "all", names);
  await measure(browser, "missing", names.filter(name => name !== "ocean.mp4"));
  await measure(browser, "duplicate", [...names, "forest-shift.mp4"].sort());
} finally { await browser.close(); }
