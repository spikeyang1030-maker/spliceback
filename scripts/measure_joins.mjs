// Compare two actual exports. The browser receives only MP4 files. Exercise
// every offered join without using the answer key to pick which ones to accept.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const editor = pathToFileURL(resolve("dist/SpliceBack.html")).href;
const roots = process.argv.slice(2);
assert.ok(roots.length, "Provide long_edit.py or jump_cuts.py output directories");

async function exportShots(page) {
  await page.click("#export");
  await page.selectOption("#format","otio");
  const [file] = await Promise.all([page.waitForEvent("download"), page.click("#save")]);
  const otio = JSON.parse(await readFile(await file.path(),"utf8"));
  let cursor = 0;
  return otio.tracks.children[0].children.map(clip => {
    const {start_time, duration} = clip.source_range;
    const source = decodeURIComponent(clip.media_references[clip.active_media_reference_key].target_url);
    const start = cursor;
    cursor += duration.value;
    assert.equal(duration.rate,24);
    return {start,end:cursor,source,sourceStart:start_time.value,status:clip.metadata.spliceback.status};
  });
}

async function exercise(page, movie, takes) {
  await page.goto(editor);
  await page.waitForSelector('body[data-state="ready"]');
  await page.click("#open");
  await page.setInputFiles("#refFile",movie);
  await page.setInputFiles("#srcFiles",takes);
  await page.click("#start");
  await page.waitForSelector('body:is([data-state="ready"],[data-state="error"])');
  assert.equal(await page.getAttribute("body","data-state"),"ready",await page.textContent("#error"));
  const before = await exportShots(page);
  let n = 0;
  while (await page.isVisible("#joins")) {
    assert.ok(++n <= before.length / 2);
    await page.click("#joins");
    if (await page.isVisible("#nextGroup")) {
      const title = await page.textContent("#reviewTitle");
      await page.click("#nextGroup");
      assert.notEqual(await page.textContent("#reviewTitle"),title);
    }
    for (const cut of await page.locator("#seams button").all()) {
      await cut.click();
      assert.equal(await cut.getAttribute("aria-pressed"),"true");
    }
    await page.click("#joinConfirm");
  }
  return {before,after:await exportShots(page),n};
}

function frameCounts(list,cuts) {
  let right = 0, wrong = 0, pending = 0, i = 0;
  for (const s of list) {
    for (let t=s.start; t<s.end; t++) {
      while (cuts[i].end<=t) i++;
      const truth = cuts[i];
      if (s.status!=="matched") pending++;
      else if (s.source===truth.source && s.sourceStart-s.start===truth.sourceStart-truth.start) right++;
      else wrong++;
    }
  }
  return {right,wrong,pending};
}

function score({before,after,n}, cuts, movie) {
  let i = 0;
  const proposals = [];
  for (const shot of after) {
    assert.equal(shot.start,before[i].start);
    const parts = [];
    while (i < before.length && before[i].end <= shot.end) parts.push(before[i++]);
    assert.equal(parts.at(-1)?.end,shot.end);
    if (parts.length === 1) {
      assert.deepEqual(parts[0],shot);
      continue;
    }
    assert.ok(parts.every(s=>s.status==="ambiguous" && s.source===movie && s.sourceStart===s.start));
    assert.equal(shot.status,"matched");
    const truth = cuts.find(c=>c.start<=shot.start && shot.start<c.end);
    const correct = shot.end<=truth.end && shot.source===truth.source &&
      shot.sourceStart-shot.start===truth.sourceStart-truth.start;
    proposals.push({...shot,pieces:parts.length,correct});
  }
  assert.equal(i,before.length);
  assert.equal(proposals.length,n);
  assert.equal(after.at(-1).end,cuts.at(-1).end);
  const pending = list=>list.filter(s=>s.status!=="matched").length;
  const extras = before.filter(s=>!cuts.some(c=>c.start===s.start)).length;
  return {pending:pending(before), remaining:pending(after), extras, removed:before.length-after.length,
    groups:n, invalid:proposals.filter(p=>!p.correct).length,
    baseline:frameCounts(before,cuts), accepted:frameCounts(after,cuts),
    frames:proposals.reduce((sum,p)=>sum+p.end-p.start,0), proposals};
}

const browser = await chromium.launch({channel:"chrome"});
try {
  for (const root of roots) {
    const plan = JSON.parse(await readFile(resolve(root,"manifest.json"),"utf8"));
    const report = {seed:plan.seed,chrome:browser.version(),runs:{}};
    assert.equal(plan.fps,24);
    for (const [name,{sources,cuts}] of Object.entries(plan.edits)) {
      for (const profile of Object.keys(plan.profiles)) {
        const movie = name+"-"+profile+".mp4";
        for (const file of [movie,...sources]) assert.match(file,/^[\w-]+\.mp4$/);
        const page = await browser.newPage({offline:true,locale:"en-US"});
        page.setDefaultTimeout(180000);
        const actual = await exercise(page,resolve(root,movie),sources.map(s=>resolve(root,s)));
        await page.close();
        const result = score(actual,cuts,movie);
        const {proposals,...metrics} = result;
        console.log(plan.seed,movie,JSON.stringify(metrics));
        report.runs[movie] = {...result,before:actual.before,after:actual.after};
      }
    }
    await writeFile(resolve(root,"joins.json"),JSON.stringify(report,null,2)+"\n");
  }
} finally { await browser.close(); }
