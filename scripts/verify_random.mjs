// Run after npm run build and python scripts/field/random_edits.py.
// Score the built app's automatic OTIO export. Only the media enters Chrome.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve, sep } from "node:path";
import { chromium } from "playwright-core";

const external = Boolean(process.argv[2]);
const root = external ? pathToFileURL(resolve(process.argv[2]) + sep) : new URL("../.cache/random/", import.meta.url);
const html = process.argv[3] ? pathToFileURL(resolve(process.argv[3])) : new URL("../dist/SpliceBack.html", import.meta.url);
const media = external ? root : new URL("../field/",root);
const plan = JSON.parse(await readFile(new URL("manifest.json", root), "utf8"));
const profiles = ["normal", "proxy"];
const edits = Object.entries(plan.edits);
assert.equal(edits.length, external ? 12 : 16);
assert.equal(plan.fps, 24);
assert.equal(plan.sourceFrames, 144);
assert.deepEqual(Object.keys(plan.profiles).sort(), profiles);

async function exportEdit(page, reference, sources) {
  await page.goto(html.href);
  await page.locator('body[data-state="ready"]').waitFor();
  await page.locator("#open").click();
  await page.locator("#refFile").setInputFiles(fileURLToPath(new URL(reference, root)));
  const files = sources.map(name => fileURLToPath(new URL(name, media)));
  await page.locator("#srcFiles").setInputFiles(files);
  await page.locator("#start").click();
  await page.locator('body:is([data-state="ready"],[data-state="error"])').waitFor();
  assert.equal(await page.locator("body").getAttribute("data-state"), "ready",
    await page.locator("#error").textContent());
  await page.locator("#export").click();
  await page.locator("#format").selectOption("otio");
  const [file] = await Promise.all([page.waitForEvent("download"), page.locator("#save").click()]);
  return JSON.parse(await readFile(await file.path(), "utf8"));
}

function readCuts(otio, reference, edit) {
  assert.equal(otio.global_start_time.value, 0);
  assert.equal(otio.global_start_time.rate, plan.fps);
  assert.equal(otio.tracks.children.length, 1);
  const [track] = otio.tracks.children;
  assert.equal(track.kind, "Video");
  let cursor = 0;
  const cuts = [];
  for (const clip of track.children) {
    const { start_time: input, duration } = clip.source_range;
    const { status, manual } = clip.metadata.spliceback;
    const media = clip.media_references[clip.active_media_reference_key];
    const source = decodeURIComponent(media.target_url);
    assert.equal(manual, false);
    assert.ok(["matched", "missing", "ambiguous"].includes(status));
    assert.equal(input.rate, plan.fps);
    assert.equal(duration.rate, plan.fps);
    assert.ok(Number.isSafeInteger(input.value) && input.value >= 0);
    assert.ok(Number.isSafeInteger(duration.value) && duration.value > 0);
    if (status === "matched") {
      assert.ok(edit.sources.includes(source));
      assert.ok(input.value + duration.value <= plan.sourceFrames);
    } else {
      // The reference fallback preserves playback but earns no linked frames.
      assert.equal(source, reference);
      assert.equal(input.value, cursor);
    }
    cuts.push({ start: cursor, end: cursor + duration.value, status, source, sourceStart: input.value });
    cursor += duration.value;
  }
  assert.equal(cursor, edit.cuts.at(-1).end, "OTIO duration differs from the plan");
  return cuts;
}

function checkPlan(name, edit) {
  assert.match(name, /^edit-\d{2}$/);
  assert.equal(edit.sources.length, external ? 6 : 3);
  assert.equal(new Set(edit.sources).size, edit.sources.length);
  for (const source of edit.sources) assert.match(source, /^[\w-]+\.mp4$/);
  assert.equal(edit.cuts.length, 8);
  let cursor = 0;
  for (const cut of edit.cuts) {
    assert.equal(cut.start, cursor);
    assert.ok(Number.isSafeInteger(cut.end) && cut.end > cursor);
    assert.ok(edit.sources.includes(cut.source));
    assert.ok(Number.isSafeInteger(cut.sourceStart) && cut.sourceStart >= 0);
    assert.ok(cut.sourceStart + cut.end - cursor <= plan.sourceFrames);
    cursor = cut.end;
  }
}

function counters() {
  return {
    frames: 0, correct: 0, unlinked: 0, ambiguous: 0, missing: 0, wrong: 0, wrongMedia: 0, wrongOffset: 0,
    cuts: 0, cutHits: 0, missedCuts: 0, extraCuts: 0, verifiedCuts: 0,
    jumps: 0, jumpHits: 0, verifiedJumps: 0,
  };
}

function score(expected, actual) {
  // Both inputs have been checked for gap-free, non-overlapping coverage.
  // Compare each frame once, even when predicted and true boundaries differ.
  const expand = list => list.flatMap(c => Array(c.end - c.start).fill(c));
  const truth = expand(expected);
  const output = expand(actual);
  const counts = counters();
  const correct = [];
  counts.frames = truth.length;
  for (const [t, want] of truth.entries()) {
    const got = output[t];
    const verdict = got.status !== "matched" ? got.status :
      got.source !== want.source ? "wrongMedia" :
      got.sourceStart - got.start !== want.sourceStart - want.start ? "wrongOffset" : "correct";
    counts[verdict]++;
    correct.push(verdict === "correct");
  }
  counts.unlinked = counts.ambiguous + counts.missing;
  counts.wrong = counts.wrongMedia + counts.wrongOffset;
  assert.equal(counts.correct + counts.unlinked + counts.wrong, counts.frames);

  // Only internal boundary positions count. A verified cut additionally
  // requires the correct source and offset immediately before and after it.
  const points = list => new Set(list.slice(1).map(c => c.start));
  const wanted = points(expected);
  const found = points(actual);
  const misses = [...wanted].filter(t => !found.has(t));
  const extras = [...found].filter(t => !wanted.has(t));
  const verified = t => found.has(t) && correct[t - 1] && correct[t];
  const jumps = [...wanted].filter(t => truth[t - 1].source === truth[t].source);
  assert.equal(jumps.length, 2);
  for (const t of jumps) {
    assert.notEqual(truth[t - 1].sourceStart - truth[t - 1].start, truth[t].sourceStart - t);
  }
  counts.cuts = wanted.size;
  counts.missedCuts = misses.length;
  counts.cutHits = counts.cuts - counts.missedCuts;
  counts.extraCuts = extras.length;
  counts.verifiedCuts = [...wanted].filter(verified).length;
  counts.jumps = jumps.length;
  counts.jumpHits = jumps.filter(t => found.has(t)).length;
  counts.verifiedJumps = jumps.filter(verified).length;
  return { counts, misses, extras };
}

const totals = Object.fromEntries(profiles.map(p => [p, { ...counters(), edits: 0, perfect: 0 }]));
const records = [];
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const context = await browser.newContext({ offline: true, locale: "en-US", acceptDownloads: true });
  const page = await context.newPage();
  for (const [name, edit] of edits) {
    checkPlan(name, edit);
    for (const profile of profiles) {
      const reference = name + "-" + profile + ".mp4";
      const otio = await exportEdit(page, reference, edit.sources);
      const actual = readCuts(otio, reference, edit);
      const result = score(edit.cuts, actual);
      records.push({ name, profile, ...result, actual });
      const sum = totals[profile];
      const c = result.counts;
      for (const key of Object.keys(c)) sum[key] += c[key];
      sum.edits++;
      if (c.correct === c.frames && !c.missedCuts && !c.extraCuts) sum.perfect++;
    }
  }
  assert.equal(records.length, edits.length * 2);
  assert.equal(totals.normal.frames, totals.proxy.frames);
  const summary = { seed: plan.seed, chrome: browser.version(), fps: plan.fps, profiles: plan.profiles, totals };
  const output = process.argv[4] ? pathToFileURL(resolve(process.argv[4])) : new URL("results.json",root);
  await writeFile(output, JSON.stringify({ ...summary, records }, null, 2) + "\n");
  console.log(JSON.stringify(summary, null, 2));
  for (const [profile, s] of Object.entries(totals)) {
    console.error(profile, s.correct + "/" + s.frames, "frames correct,", s.unlinked, "unlinked,",
      s.wrong, "wrong,", s.missedCuts + "/" + s.cuts, "cuts missed,", s.extraCuts, "extra");
  }
} finally {
  await browser.close();
}
