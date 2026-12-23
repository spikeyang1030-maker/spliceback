// Exercise user-imported files, editing and playback in the built offline app.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const file = name => fileURLToPath(new URL("../demo/" + name, import.meta.url));
const { reference, sources, fps, cuts } = JSON.parse(await readFile(file("manifest.json"), "utf8"));
const total = cuts.at(-1).end;
const browser = await chromium.launch({ channel: "chrome", headless: true });
const issues = [];

async function ready(page, expected = "ready") {
  await page.waitForFunction(() => ["ready", "error"].includes(document.body.dataset.state), null, {
    timeout: 120_000,
  });
  const state = await page.locator("body").getAttribute("data-state");
  assert.equal(state, expected, await page.locator("#error").textContent());
}

// Check the media element after the browser has decoded the requested frame.
// Timecode labels alone could pass even if a seek silently failed.
async function videoFrame(page, id, expected) {
  const video = page.locator("#" + id);
  await page.waitForFunction(id => {
    const v = document.getElementById(id);
    return v.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && !v.seeking;
  }, id);
  const [position, duration] = await video.evaluate(v => [v.currentTime, v.duration]);
  assert.equal(Math.floor(position * fps), expected, id + " at " + position + " seconds");
  assert.ok(position >= 0 && position < duration);
  return Math.round(duration * fps);
}

async function readEdit(page) {
  await page.click("#export");
  await page.selectOption("#format", "otio");
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#save")]);
  const timeline = JSON.parse(await readFile(await download.path(), "utf8"));
  const edit = [];
  for (const clip of timeline.tracks.children[0].children) {
    const media = clip.media_references[clip.active_media_reference_key];
    const { start_time, duration } = clip.source_range;
    assert.ok(start_time.value >= 0 && duration.value > 0);
    assert.ok(start_time.value + duration.value <= media.available_range.duration.value);
    for (let i = 0; i < duration.value; i++) {
      edit.push({ name: decodeURIComponent(media.target_url), frame: start_time.value + i, ...clip.metadata.spliceback });
    }
  }
  assert.equal(edit.length, total);
  return edit;
}

async function imports(page) {
  const last = cuts.at(-1);
  await page.click("#open");
  await page.setInputFiles("#refFile", file(reference));
  await page.setInputFiles("#srcFiles", sources.map(file));
  const removal = page.locator("#fileList button", { hasText: last.source });
  await removal.click();
  await page.click("#start");
  await ready(page);
  assert.equal(await page.locator("#title").textContent(), reference);
  const partial = await readEdit(page);
  await page.click("#pending");
  await videoFrame(page, "first", last.start);
  assert.ok(await page.isHidden("#applyNext"));
  assert.ok(await page.isDisabled("#diff"), "Cannot compare a missing source");
  await page.click("#apply");
  assert.ok(await page.isHidden("#pending"));
  assert.match(await page.textContent("#result"), /4 linked · 1 kept/);
  await videoFrame(page, "source", last.start);
  await page.click("#next");
  await page.click("#split");
  assert.match(await page.textContent("#result"), /4 linked · 2 kept/);
  const kept = await readEdit(page);
  assert.match(await page.textContent("#exportInfo"), /0 unresolved · 2 kept/);
  for (let i = last.start; i < total; i++) {
    assert.equal(kept[i].status, "kept");
    assert.equal(kept[i].name, reference);
    assert.equal(kept[i].frame, i);
  }
  await page.click("#undo");
  await page.click("#undo");
  assert.ok(await page.isVisible("#pending"));
  assert.deepEqual(await readEdit(page), partial);
  for (const cut of cuts) {
    for (let i = cut.start; i < cut.end; i++) {
      if (cut.source === last.source) {
        assert.notEqual(partial[i].status, "matched");
        assert.equal(partial[i].name, reference);
        assert.equal(partial[i].frame, i);
      } else {
        assert.equal(partial[i].name, cut.source);
        assert.equal(partial[i].frame, cut.sourceStart + i - cut.start);
      }
    }
  }
  await page.click("#open");
  await page.setInputFiles("#srcFiles", file(last.source));
  await page.setInputFiles("#srcFiles", file(last.source));
  await page.click("#start");
  await ready(page, "error");
  assert.match(await page.locator("#error").textContent(), /unique|duplicate/i);
  await page.click("#retry");
  assert.equal(await removal.count(), 2);
  await removal.last().click();
  await page.click("#start");
  await ready(page);
  const edit = await readEdit(page);
  for (const cut of cuts) {
    for (let i = cut.start; i < cut.end; i++) {
      assert.equal(edit[i].name, cut.source);
      assert.equal(edit[i].frame, cut.sourceStart + i - cut.start);
      assert.equal(edit[i].status, "matched");
    }
  }
  console.log("Verified missing-source fallback, explicit keep, split, undo, duplicate rejection and full recovery.");
  return edit;
}

async function keyboard(page) {
  await page.locator("#strip button").nth(1).click();
  await page.click("#handle");
  await videoFrame(page, "ref", cuts[1].start);
  await videoFrame(page, "source", Math.max(0, cuts[1].sourceStart - 2 * fps));
  await page.click("#resetShot");
  await videoFrame(page, "source", cuts[1].sourceStart);
  await page.click("h1");
  assert.equal(await page.evaluate(() => document.activeElement.tagName), "BODY");
  await page.keyboard.press("ArrowLeft");
  await videoFrame(page, "ref", cuts[0].end - 1);
  await videoFrame(page, "source", cuts[0].sourceStart + cuts[0].end - 1);
  await page.keyboard.press("ArrowRight");
  await videoFrame(page, "ref", cuts[1].start);
  await videoFrame(page, "source", cuts[1].sourceStart);
  // Pause between frame boundaries. A cancelled animation callback used to
  // leave the playhead and linked source one frame behind the paused video.
  for (const seconds of [0.14, 0.23, 0.19]) {
    const start = await page.locator("#ref").evaluate(v => v.currentTime);
    await page.keyboard.press("Space");
    await page.waitForFunction(target => {
      const v = document.querySelector("#ref");
      return !v.paused && v.currentTime > target;
    }, start + seconds);
    await page.keyboard.press("Space");
    await page.waitForFunction(() => document.querySelector("#ref").paused);
    await page.locator('#play[aria-label="Play"]').waitFor();
    const frame = Number(await page.inputValue("#playhead"));
    assert.ok(frame > Math.floor(start * fps));
    const cut = cuts.find(c => c.start <= frame && frame < c.end);
    await videoFrame(page, "ref", frame);
    await videoFrame(page, "source", cut.sourceStart + frame - cut.start);
  }
  console.log("Verified keyboard play, pause and stepping across a cut.");
}

async function review(page, original) {
  const last = cuts.at(-1);
  const replacement = cuts[0].source;
  await page.locator("#shots tr").last().locator("button").click();
  await videoFrame(page, "first", last.start);
  await videoFrame(page, "take", last.sourceStart);
  await page.locator("#probe").press("End");
  await videoFrame(page, "first", last.end-1);
  await videoFrame(page, "take", last.sourceStart + last.end - last.start - 1);
  assert.equal(await page.inputValue("#frame"),String(last.sourceStart));
  await page.locator("#probe").press("Home");
  await videoFrame(page, "first", last.start);
  await videoFrame(page, "take", last.sourceStart);
  await page.click("#diff");
  await page.locator("#delta").waitFor();
  await page.fill("#frame", "");
  assert.ok(await page.isHidden("#delta"));
  assert.ok(await page.isDisabled("#probe"));
  assert.ok(await page.isDisabled("#diff"));
  await page.fill("#frame", String(last.sourceStart));
  await page.locator("#delta").waitFor();
  const meanRed = () => page.locator("#delta").evaluate(canvas => {
    const data = canvas.getContext("2d").getImageData(0,0,canvas.width,canvas.height).data;
    let sum = 0;
    for (let i=0; i<data.length; i+=4) sum += data[i];
    return sum/(data.length/4);
  });
  const aligned = await meanRed();
  assert.ok(aligned < 45);
  await page.selectOption("#choice", { label: replacement });
  const length = await videoFrame(page, "take", 0);
  await page.waitForFunction(() => {
    const canvas = document.querySelector("#delta");
    const pixels = canvas.getContext("2d").getImageData(0,0,canvas.width,canvas.height).data;
    let sum = 0;
    for (let i=0; i<pixels.length; i+=4) sum += pixels[i];
    return sum > 100 * pixels.length/4;
  });
  assert.ok(await meanRed() > aligned + 50, "the proposed source must visibly change the difference image");
  await page.click("#diff");
  assert.ok(await page.isHidden("#delta"));
  const maximum = length - (last.end - last.start);
  assert.equal(Number(await page.getAttribute("#frame", "max")), maximum);
  for (const invalid of ["-1", "0.5", String(maximum + 1), ""]) {
    await page.fill("#frame", invalid);
    assert.ok(await page.isDisabled("#apply"), "Allowed invalid in point " + invalid);
  }
  await page.fill("#frame", String(maximum));
  await videoFrame(page, "take", maximum);
  await page.click("#apply");
  await videoFrame(page, "source", maximum);
  await page.locator("#playhead").press("End");
  await videoFrame(page, "ref", total - 1);
  await videoFrame(page, "source", length - 1);
  const updated = await readEdit(page);
  assert.deepEqual(updated.slice(0, last.start), original.slice(0, last.start));
  for (let i = last.start; i < total; i++) {
    assert.equal(updated[i].name, replacement);
    assert.equal(updated[i].frame, maximum + i - last.start);
    assert.equal(updated[i].manual, true);
    assert.equal(updated[i].score, null);
  }
  await page.click("#split");
  assert.equal(await page.locator("#shots tr").count(), cuts.length + 1);
  assert.deepEqual(await readEdit(page), updated);
  await page.click("#example");
  await page.locator("#discard").waitFor();
  await page.click("#keep");
  assert.equal(await page.locator("#shots tr").count(), cuts.length + 1);
  assert.deepEqual(await readEdit(page), updated);
  await page.click("#undo");
  assert.equal(await page.locator("#shots tr").count(), cuts.length);
  await page.click("#undo");
  assert.ok(await page.isDisabled("#undo"));
  await videoFrame(page, "source", last.sourceStart + last.end - last.start - 1);
  assert.deepEqual(await readEdit(page), original);
  console.log("Verified manual trim limits, last decoded frame, split, undo and OTIO downloads.");
}

async function reviewQueue(page) {
  // A second copy of one source makes shots 1 and 3 ambiguous.
  await page.click("#open");
  await page.setInputFiles("#srcFiles", {
    name: "copy.mp4", mimeType: "video/mp4", buffer: await readFile(file(cuts[0].source)),
  });
  await page.click("#start");
  await ready(page);
  assert.match(await page.textContent("#result"), /2 to review/);
  await page.locator("#shots button").nth(1).click();
  assert.ok(await page.isHidden("#applyNext"), "Already linked");
  await page.keyboard.press("Escape");

  for (const width of [320, 390, 1366]) {
    await page.setViewportSize({ width, height: 768 });
    for (const zh of [true, false]) {
      await page.click("#lang");
      await page.locator("#shots button").first().click();
      assert.ok(await page.isVisible("#rankingHint"));
      assert.match(await page.textContent("#rankingHint"), zh ? /运动.*相似度.*置信度/ : /Motion.*similarity.*confidence/);
      assert.equal(await page.textContent("#applyNext"), zh ? "应用并继续" : "Apply & next");
      assert.ok(await page.locator("#review").evaluate(d => d.scrollWidth <= d.clientWidth &&
        d.querySelector("#apply").offsetTop === d.querySelector("#applyNext").offsetTop));
      await page.keyboard.press("Escape");
    }
  }

  await page.click("#pending");
  assert.equal(await page.textContent("#reviewTitle"), "Review shot 3");
  await page.fill("#frame", "-1");
  assert.ok(await page.isDisabled("#applyNext"));
  assert.ok(await page.isDisabled("#apply"));
  await page.fill("#frame", "7");
  await page.locator("#probe").press("End");
  await page.click("#diff");
  await page.click("#applyNext");
  assert.equal(await page.textContent("#reviewTitle"), "Review shot 1");
  assert.equal(await page.inputValue("#probe"), "0");
  assert.equal(await page.getAttribute("#diff", "aria-pressed"), "false");
  await videoFrame(page, "first", cuts[0].start);
  await videoFrame(page, "take", cuts[0].sourceStart);
  assert.ok(await page.isHidden("#applyNext"));
  assert.match(await page.textContent("#result"), /1 to review/);
  await page.keyboard.press("Escape");
  const partial = await readEdit(page);
  assert.equal(partial[cuts[2].start].frame, 7);
  assert.equal(partial[0].status, "ambiguous");
  await page.click("#undo");
  assert.match(await page.textContent("#result"), /2 to review/);

  // With three pending shots, the button remains in place after one click.
  await page.click("#next");
  await page.click("#split");
  await page.locator("#shots button").first().click();
  await page.dblclick("#applyNext");
  assert.equal(await page.textContent("#reviewTitle"), "Review shot 2");
  assert.match(await page.textContent("#result"), /2 to review/);
  await page.click("#apply");
  assert.ok(await page.isHidden("#review"));
  assert.match(await page.textContent("#result"), /1 to review/);
  for (let i = 0; i < 3; i++) await page.click("#undo");

  await page.locator("#shots button").first().click();
  await page.selectOption("#choice", { label: "Use the finished export" });
  await page.click("#applyNext");
  assert.equal(await page.textContent("#reviewTitle"), "Review shot 3");
  await page.click("#apply");
  assert.ok(await page.isHidden("#review"));
  assert.match(await page.textContent("#result"), /4 linked · 1 kept/);
  console.log("Verified one-at-a-time review, wraparound, undo and bilingual review layouts.");
}

async function mobile(page) {
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 760 });
    for (const language of ["zh-CN", "en"]) {
      await page.click("#lang");
      assert.equal(await page.locator("html").getAttribute("lang"), language);
      assert.equal(/\p{Script=Han}/u.test(await page.locator("h1").textContent()), language === "zh-CN");
      for (const selector of [null, "#open", "#export", "#shots button"]) {
        if (selector) await page.locator(selector).first().click();
        const excess = await page.evaluate(() => {
          const box = document.querySelector("dialog[open]") ?? document.documentElement;
          return box.scrollWidth - box.clientWidth;
        });
        if (excess > 1) issues.push(`${width}px ${language} ${selector ?? "page"} overflows by ${excess}px`);
        if (selector) await page.keyboard.press("Escape");
      }
    }
  }
}

try {
  const context = await browser.newContext({ locale: "en-US", offline: true, acceptDownloads: true });
  context.on("request", req => { if (/^https?:/i.test(req.url())) issues.push(req.url()); });
  const page = await context.newPage();
  page.on("pageerror", error => issues.push(error.message));
  await page.goto(new URL("../dist/SpliceBack.html", import.meta.url).href);
  await ready(page);
  const original = await imports(page);
  await keyboard(page);
  await review(page, original);
  await mobile(page);
  await reviewQueue(page);
  await context.close();
  assert.deepEqual(issues, []);
  console.log("Verified mobile layouts and language switching offline.");
} finally {
  await browser.close();
}
