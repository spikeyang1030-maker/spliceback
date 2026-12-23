// Exercise real audio-bearing imports and downloads from the offline browser.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";

const root = resolve(process.argv[2] || ".cache/mix");
const manifest = JSON.parse(await readFile(new URL("../demo/manifest.json", import.meta.url), "utf8"));
const reference = "成片 & mix.mp4";
const browser = await chromium.launch({channel:"chrome", headless:true, args:["--mute-audio"]});
const issues = [];
try {
  const page = await browser.newPage({locale:"en-US",offline:true});
  page.on("pageerror", e => issues.push(e.message));
  page.on("request", r => { if (/^https?:/.test(r.url())) issues.push(r.url()); });
  page.setDefaultTimeout(12000);
  const option = page.locator("#mix");
  const listen = page.locator("#listen");
  const muted = () => page.locator("#ref").evaluate(v => v.muted);
  async function ready() {
    await page.waitForFunction(() => ["ready","error"].includes(document.body.dataset.state));
    assert.equal(await page.getAttribute("body","data-state"), "ready", await page.textContent("#error"));
  }
  async function download(button, file) {
    const [out] = await Promise.all([page.waitForEvent("download"), page.click(button)]);
    if (file) await out.saveAs(file);
    return readFile(await out.path(), "utf8");
  }
  async function openExport(format) {
    await page.click("#export");
    await page.selectOption("#format", format);
    assert.ok(await option.isEnabled(), await page.textContent("#mixNote"));
  }

  await page.goto(new URL("../dist/SpliceBack.html",import.meta.url).href);
  await ready();
  assert.ok(await listen.isVisible() && await muted());
  await page.click("#export");
  assert.ok(await option.isVisible() && !(await option.isChecked()));
  await page.keyboard.press("Escape");

  for (const [name,rate] of [["stereo24",24], ["mono2997",30000/1001]]) {
    const folder = join(root,name);
    const filenames = [reference,...manifest.sources].map(n => join(folder,n));
    await page.click("#open");
    await page.setInputFiles("#refFile", filenames[0]);
    await page.setInputFiles("#srcFiles", filenames.slice(1));
    await page.click("#start");
    await ready();
    assert.ok(await listen.isVisible() && await muted());
    await listen.click();
    assert.equal(await muted(), false);
    await page.click("#play");
    await page.waitForFunction(() => document.querySelector("#ref").currentTime > .2);
    assert.ok(await page.locator("#source").evaluate(v => v.muted));
    await openExport("otio");
    assert.ok(!(await option.isChecked()), "Preview must not select audio export");
    const before = JSON.parse(await download("#save",join(folder,"video.otio")));
    assert.equal(before.tracks.children.length,1);

    await openExport("otio");
    await option.check();
    const mixed = JSON.parse(await download("#save",join(folder,"audio.otio")));
    const a1 = mixed.tracks.children.pop();
    assert.deepEqual(mixed,before);
    assert.equal(a1.kind,"Audio");
    assert.equal(a1.children.length,1);
    const clip = a1.children[0];
    assert.equal(clip.media_references.DEFAULT_MEDIA.target_url,encodeURIComponent(reference));
    assert.equal(clip.source_range.start_time.value,0);
    assert.equal(clip.source_range.duration.value,240);
    assert.equal(clip.source_range.duration.rate,rate);
    const shots = before.tracks.children[0].children;
    assert.deepEqual(shots.map(c => [c.name,c.source_range.start_time.value,c.source_range.duration.value]),
      manifest.cuts.map(c => [c.source,c.sourceStart,c.end-c.start]));

    await openExport("mlt");
    await option.check();
    const xml = await download("#save",join(folder,"audio.mlt"));
    assert.match(xml,/shotcut:audio">1/);
    assert.match(xml,/成片 &amp; mix\.mp4/);
    await openExport("mlt");
    await option.uncheck();
    assert.doesNotMatch(await download("#save"),/shotcut:audio|mix\.mp4/);
    await openExport("otio");
    await option.check();
    for (const format of ["xml","csv"]) {
      await page.selectOption("#format",format);
      assert.ok(await option.isHidden() && await option.isDisabled());
    }
    await page.selectOption("#format","mlt");
    assert.equal(await option.isChecked(),false);
    await option.check();
    await page.keyboard.press("Escape");
    await openExport("mlt");
    assert.equal(await option.isChecked(), false, "Closing the dialog must reset audio export");
    await page.keyboard.press("Escape");
    await page.click("#saveSession");
    const project = await download("#saveProgress");
    await page.click("#lang");
    await page.click("#open");
    await page.click("#resume");
    await page.setInputFiles("#sessionFile",{
      name:"saved.json", mimeType:"application/json", buffer:Buffer.from(project),
    });
    await page.locator("#mediaDrop").waitFor();
    await page.setInputFiles("#relinkMedia",filenames.toReversed());
    await page.click("#restore");
    await page.locator("#projectFile").waitFor({state:"hidden"});
    await ready();
    assert.ok(await muted() && await listen.isVisible());
    await page.setViewportSize({width:320,height:700});
    await openExport("mlt");
    assert.equal(await option.isChecked(),false);
    assert.match(await page.textContent("#mixNote"), name === "stereo24" ? /立体声/ : /单声道/);
    assert.ok(await page.locator("#output").evaluate(d => d.scrollWidth <= d.clientWidth));
    await option.check();
    assert.equal(await download("#save"),xml);
    await page.setViewportSize({width:1240,height:800});
    await page.click("#lang");
    await page.click("#example");
    await ready();
    assert.ok(await listen.isVisible() && await muted());
    console.log("Verified A1, V1, muted preview, project reopen and downloads for",name);
  }
  const folder = join(root,"stereo24");
  for (const [name,note] of [["short",/timing/],["trimmed",/timing/],["dual",/several/],
                             ["surround",/AAC-LC/],["reversed",/44\.1/]]) {
    await page.click("#open");
    await page.setInputFiles("#refFile",join(folder,name+".mp4"));
    await page.setInputFiles("#srcFiles",manifest.sources.map(n => join(folder,n)));
    await page.click("#start");
    await ready();
    const available = name === "reversed";
    await page.click("#export");
    await page.selectOption("#format","otio");
    assert.match(await page.textContent("#mixNote"),note);
    assert.equal(await option.isEnabled(),available);
    assert.equal(await option.isVisible(),available);
    assert.equal(await option.isChecked(),false);
    if (available) await option.check();
    const tracks = JSON.parse(await download("#save")).tracks.children;
    assert.equal(tracks.length,available ? 2 : 1);
    assert.deepEqual(tracks[0].children.map(c => c.name),manifest.cuts.map(c => c.source));
    await page.click("#example");
    await ready();
  }
  console.log("Verified short, trimmed, duplicate, surround and audio-first 44.1 kHz streams.");
  assert.deepEqual(issues,[]);
} finally {
  await browser.close();
}
