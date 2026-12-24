// node scripts/verify_rough.mjs [path/to/SpliceBack-Wide.html]
import { chromium } from "playwright-core";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { unzipSync } from "fflate";
import assert from "node:assert/strict";

const url = pathToFileURL(resolve(process.argv[2] ?? "dist/SpliceBack-Wide.html"));
const output = resolve(".cache/rough-cut");
const browser = await chromium.launch({channel:"chrome"});
try {
  const page = await browser.newPage({offline:true, locale:"en-US", acceptDownloads:true});
  const issues = [];
  page.on("pageerror", e => issues.push(e.message));
  page.on("request", r => { if (/^https?:/i.test(r.url())) issues.push(r.url()); });
  async function file(button) {
    const [download] = await Promise.all([page.waitForEvent("download"), page.click(button)]);
    return readFile(await download.path());
  }
  async function save() {
    await page.click("#saveSession");
    return file("#saveProgress");
  }
  async function render(name) {
    await page.click("#roughStart");
    await page.waitForSelector("#roughSave:visible, #roughStart:visible", {timeout:120000});
    assert.ok(await page.isVisible("#roughSave"), await page.textContent("#roughStatus"));
    await page.waitForFunction(() => document.querySelector("#roughPlayer").readyState >= 2);
    const media = await page.locator("#roughPlayer").evaluate(v => [v.videoWidth,v.videoHeight,v.duration]);
    assert.deepEqual(media,[1280,720,10]);
    await writeFile(resolve(output,name),await file("#roughSave"));
  }
  await page.goto(url.href);
  await page.waitForSelector("#workspace");
  assert.ok(await page.isHidden("#rough"));
  await page.click("#omitTake");
  await page.waitForSelector("#rough:enabled");
  assert.ok(await page.isHidden("#goCut"));
  assert.equal(await page.locator("#shots tr").count(),4);
  const baseline = await save();
  const before = JSON.parse(baseline);
  assert.deepEqual(before.edit.sources.map(s=>s.name),["skyline.mp4","station.mp4"]);
  assert.deepEqual(before.edit.segments.map(s=>s.status),["matched","missing","matched","matched"]);

  // A saved partial sample must reopen without the omitted original.
  await page.reload();
  await page.waitForSelector("#workspace");
  await page.click("#open");
  await page.click("#resume");
  await page.setInputFiles("#sessionFile",{name:"rough.spliceback.json",mimeType:"application/json",buffer:baseline});
  await page.click("#reopenSample");
  await page.waitForSelector("#rough:enabled");
  assert.deepEqual(JSON.parse(await save()),before);

  await page.click("#export");
  await page.selectOption("#format","mlt");
  assert.ok(await page.isDisabled("#originalSize"));
  assert.match((await file("#save")).toString(), /<profile width="360" height="640"/);
  await page.click("#rough");
  assert.equal(await page.textContent("#wideTotal"),"Wide 177 frames");
  assert.equal(await page.textContent("#verticalTotal"),"Portrait 63 frames");
  assert.match(await page.innerText("#roughShots"),/00:00:02:07 – 00:00:04:22/);
  const contents=unzipSync(await file("#roughProject"));
  const names=["LICENSE.txt","cuts.csv","offset.mp4","rough.mlt","skyline.mp4","station.mp4"];
  assert.deepEqual(Object.keys(contents).sort(),names);
  assert.match(Buffer.from(contents["cuts.csv"]).toString(), /55,118,missing,"offset.mp4",55,118,/);
  assert.match(Buffer.from(contents["rough.mlt"]).toString(), /\[Portrait fallback\] offset.mp4/);
  await mkdir(output,{recursive:true});
  for (const name of names) await writeFile(resolve(output,name),contents[name]);
  await page.click("#roughStart");
  await page.click("#roughStop");
  assert.ok(await page.isHidden("#roughSave"));
  assert.ok(await page.isEnabled("#roughStart"));
  await render("rough.mp4");
  await page.click("#roughShots .roughLocate");
  await page.waitForFunction(()=>{
    const v=document.querySelector("#roughPlayer");
    return !v.seeking && v.paused && Math.floor(v.currentTime*24)===55;
  });
  await page.keyboard.press("Escape");
  assert.deepEqual(JSON.parse(await save()),before);

  await page.setViewportSize({width:320,height:720});
  await page.click("#lang");
  assert.equal(await page.getAttribute("html","lang"),"zh-CN");
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.click("#rough");
  assert.ok(await page.locator("#roughCut").evaluate(n=>n.scrollWidth<=n.clientWidth));
  assert.equal(await page.textContent("#verticalTotal"),"竖屏 63 帧");
  assert.ok(await page.isHidden("#roughPlayer"));
  await page.click("#roughShots button:first-child");
  assert.match(await page.textContent("#reviewTitle"),/复核镜头 2/);
  await page.keyboard.press("Escape");

  // Keep an additional, contiguous shot. Its suggested original stays out.
  await page.setViewportSize({width:1280,height:800});
  await page.locator("#shots button").nth(2).click();
  await page.selectOption("#choice",{label:"沿用成片"});
  await page.click("#apply");
  await page.click("#rough");
  assert.equal(await page.locator("#roughShots button:first-child").count(),2);
  assert.equal(await page.textContent("#verticalTotal"),"竖屏 130 帧");
  await render("two.mp4");
  await page.locator("#roughShots .roughLocate").last().click();
  await page.waitForFunction(()=>{
    const v=document.querySelector("#roughPlayer");
    return !v.seeking && v.paused && Math.floor(v.currentTime*24)===118;
  });
  await page.keyboard.press("Escape");
  await page.click("#undo");
  await page.click("#omitTake");
  await page.waitForSelector("#goCut:enabled");
  assert.ok(await page.isHidden("#rough"));
  assert.equal(await page.textContent("#goCut"),"制作横屏 MP4");
  assert.deepEqual(issues, []);
  console.log("Verified missing take, partial session, default export, ZIP, cancel, two MP4s, narrow Chinese review, undo and restore.");
} finally { await browser.close(); }
