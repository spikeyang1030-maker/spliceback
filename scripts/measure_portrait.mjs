// From the repository root: node scripts/measure_portrait.mjs <portrait.py output> ...
// Only the MP4s go to Chrome. The manifest stays in Node for scoring the downloads.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const editor = pathToFileURL(resolve("dist/SpliceBack.html")).href;
// --batches searches alternating halves in both orders. Tick every
// suggestion during measurement so an incorrect one counts against us.
const split = process.argv[2] === "--batches";
const roots = process.argv.slice(split ? 3 : 2);
assert.ok(roots.length, "Provide one or more portrait.py output directories");

async function download(page, button, suffix) {
  const [file] = await Promise.all([page.waitForEvent("download"), page.click(button)]);
  assert.ok(file.suggestedFilename().endsWith(suffix));
  return JSON.parse(await readFile(await file.path(), "utf8"));
}

async function exercise(page, reference, sources) {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", req => { if (/^https?:/i.test(req.url())) errors.push("Network request"); });
  await page.goto(editor);
  await page.waitForSelector('body[data-state="ready"]');
  await page.click("#open");
  await page.setInputFiles("#refFile", reference);
  await page.setInputFiles("#srcFiles", sources);
  await page.check("#portrait");
  const start = performance.now();
  await page.click("#start");
  await page.waitForSelector('body:is([data-state="ready"],[data-state="error"])');
  const ms = Math.round(performance.now() - start);
  assert.equal(await page.getAttribute("body", "data-state"), "ready", await page.textContent("#error"));

  const result = await snapshot(page);
  assert.deepEqual(errors, []);
  return {...result,ms,errors};
}

async function snapshot(page) {
  await page.click("#export");
  await page.selectOption("#format", "otio");
  const otio = await download(page, "#save", ".otio");
  await page.click("#saveSession");
  const {edit} = await download(page, "#saveProgress", ".spliceback.json");
  assert.equal(edit.portrait, true);
  return {otio, edit};
}

// The OTIO video track determines the actual links. Require the session to
// agree on each one before using its crop estimates and unconfirmed hints.
function exportedShots(otio, edit) {
  const {reference, sources, segments} = edit;
  const track = otio.tracks.children[0];
  assert.equal(track.kind, "Video");
  assert.equal(track.children.length, segments.length);
  const names = new Map(sources.map(s => [s.id, s.name]));
  let cursor = 0;
  return track.children.map((clip, i) => {
    const {start_time, duration} = clip.source_range;
    assert.equal(start_time.rate, reference.fps);
    assert.equal(duration.rate, reference.fps);
    assert.ok(Number.isInteger(duration.value) && duration.value > 0);
    const start = cursor;
    cursor += duration.value;
    const {status, manual} = clip.metadata.spliceback;
    assert.equal(manual, false);
    const source = decodeURIComponent(clip.media_references[clip.active_media_reference_key].target_url);
    const shot = {start, end:cursor, status, source, sourceStart:start_time.value};
    const segment = segments[i], match = segment.match;
    assert.equal(status === "matched", !!match);
    assert.deepEqual(shot, {
      start:segment.start, end:segment.end, status:segment.status,
      source:match ? names.get(match.sourceId) : reference.name,
      sourceStart:match ? match.sourceStart : segment.start,
    });
    if (match) shot.cropX = match.cropX;
    else if (segment.alternatives.length) {
      const {sourceId, sourceStart, cropX} = segment.alternatives[0];
      shot.suggestion = {source:names.get(sourceId), sourceStart, cropX};
    }
    return shot;
  });
}

function score(plan, shots) {
  const {cuts, frames, profiles:{offset:{xByCut}}} = plan;
  assert.equal(cuts.length, xByCut.length);
  assert.equal(cuts.at(-1).end, frames);
  assert.equal(shots.at(-1).end, frames);
  const truth = [];
  for (const [i, cut] of cuts.entries()) {
    assert.equal(cut.start, truth.length);
    assert.ok(Number.isInteger(cut.end) && cut.end > cut.start);
    for (let t = cut.start; t < cut.end; t++) truth.push(i);
  }

  let correct = 0, wrong = 0, unresolved = 0, confirmed = 0, exact = 0, exactSuggestions = 0;
  const errors = [];
  for (const shot of shots) {
    const {start, end, source, sourceStart} = shot;
    const index = truth[start], cut = cuts[index];
    const whole = start === cut.start && end === cut.end;
    const same = candidate => candidate?.source === cut.source && candidate.sourceStart === cut.sourceStart;
    if (shot.status !== "matched") {
      unresolved += end - start;
      if (whole && same(shot.suggestion)) exactSuggestions++;
      continue;
    }
    confirmed++;
    shot.exact = whole && same(shot);
    if (shot.exact) exact++;
    assert.ok(Number.isInteger(shot.cropX));
    // A shot spanning two real cuts has no single true crop.
    if (end <= cut.end && source === cut.source) {
      shot.dx = shot.cropX - xByCut[index];
      errors.push(Math.abs(shot.dx));
    }
    shot.wrongFrames = 0;
    for (let t = start; t < end; t++) {
      const expected = cuts[truth[t]];
      if (source === expected.source && sourceStart - start === expected.sourceStart - expected.start) correct++;
      else shot.wrongFrames++;
    }
    wrong += shot.wrongFrames;
  }
  assert.equal(correct + wrong + unresolved, frames);
  return {
    frames:{total:frames, correct, wrong, unresolved},
    shots:{expected:cuts.length, exported:shots.length, confirmed, exact, exactSuggestions},
    crop:{compared:errors.length, exact:errors.filter(x => x === 0).length,
      meanAbsDx:errors.length ? errors.reduce((a,b) => a+b, 0) / errors.length : null,
      maxAbsDx:errors.length ? Math.max(...errors) : null},
  };
}

async function batches(browser, root, plan, first) {
  const {sourceDir, sources, profiles:{offset:{reference}}} = plan;
  const group = parity => sources.filter((_,i)=>i%2===parity).map(s=>resolve(sourceDir,s));
  const page = await browser.newPage({offline:true,locale:"en-US",acceptDownloads:true});
  page.setDefaultTimeout(180000);
  const {edit,otio,errors,ms} = await exercise(page,resolve(root,reference),group(first));
  const before = score(plan,exportedShots(otio,edit));
  const start = performance.now();
  await page.click("#addTakes");
  await page.setInputFiles("#extraTakes",group(1-first));
  await page.waitForSelector("#fillAgain:visible, #fillError:not(:empty)");
  assert.equal(await page.textContent("#fillError"),"");
  const scanMs = Math.round(performance.now()-start);
  const choices = page.locator("#fillList li input");
  const offers = await choices.count();
  assert.equal(await page.locator("#fillList input:checked").count(),0);
  if (offers) {
    if (offers === 1) await choices.check();
    else await page.check("#fillAll");
    await page.click("#fillApply");
  } else await page.click("#fillClose");
  const after = await snapshot(page);
  assert.deepEqual(after.edit.sources.slice(0,edit.sources.length),edit.sources);
  const kept = new Map(after.edit.segments.map(s=>[s.start,s]));
  for (const shot of edit.segments) {
    assert.ok(kept.has(shot.start));
    if (shot.match) assert.deepEqual(kept.get(shot.start),shot);
  }
  const segments = exportedShots(after.otio,after.edit);
  const result = score(plan,segments);
  const added = {correct:result.frames.correct-before.frames.correct, wrong:result.frames.wrong-before.frames.wrong};
  assert.ok(added.correct>=0 && added.wrong>=0);
  if (offers) {
    await page.click("#undo");
    const restored = await snapshot(page);
    assert.deepEqual(restored.edit,edit);
    assert.deepEqual(restored.otio,otio);
  }
  assert.deepEqual(errors,[]);
  await page.close();
  const report = {first:edit.sources.map(s=>s.name),seed:plan.seed,chrome:browser.version(),ms,scanMs,
    before:before.frames,offers,added,...result};
  console.log(root,JSON.stringify(report));
  await writeFile(resolve(root,"batch-"+first+".json"),JSON.stringify({...report,segments},null,2)+"\n");
}

const browser = await chromium.launch({channel:"chrome"});
try {
  for (const root of roots) {
    const plan = JSON.parse(await readFile(resolve(root, "manifest.json"), "utf8"));
    const {sources, sourceDir, profiles:{offset:{reference}}} = plan;
    for (const name of [reference, ...sources]) assert.match(name, /^[\w-]+\.mp4$/);
    if (split) {
      await batches(browser,root,plan,0);
      await batches(browser,root,plan,1);
      continue;
    }
    const page = await browser.newPage({offline:true, locale:"en-US", acceptDownloads:true});
    page.setDefaultTimeout(180000);
    const {otio, edit, ms} = await exercise(page, resolve(root, reference), sources.map(s => resolve(sourceDir, s)));
    await page.close();
    assert.equal(edit.reference.name, reference);
    assert.equal(edit.reference.fps, plan.fps);
    assert.equal(edit.reference.frameCount, plan.frames);
    const segments = exportedShots(otio, edit);
    const report = {seed:plan.seed, chrome:browser.version(), ms, ...score(plan, segments)};
    console.log(root, JSON.stringify(report));
    await writeFile(resolve(root, "portrait.json"), JSON.stringify({...report, segments}, null, 2) + "\n");
  }
} finally { await browser.close(); }
