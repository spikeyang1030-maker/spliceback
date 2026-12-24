// Run after scripts/verify_wide.mjs --pack. No network, including for the source takes.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { unzipSync } from "fflate";
import { chromium } from "playwright-core";

const dir = resolve(".cache/wide-demo");
const archive = unzipSync(await readFile(resolve(dir,"SpliceBack-timeline.zip")));
const file = (name,mimeType="video/mp4")=>({name,mimeType,buffer:Buffer.from(archive[name])});
const media = ["station.mp4","offset.mp4","skyline.mp4","geese.mp4"].map(name=>file(name));
const browser = await chromium.launch({channel:process.env.TEST_BROWSER || "chrome"});
const issues = [];

async function open(edition, query) {
  const page = await browser.newPage({offline:true,acceptDownloads:true,locale:"en-US"});
  page.on("pageerror",e=>issues.push(e.message));
  page.on("request",r=>{ if (/^https?:/i.test(r.url())) issues.push(r.url()); });
  page.setDefaultTimeout(60000);
  await page.goto(pathToFileURL(resolve("dist/SpliceBack-"+edition+".html")).href+query);
  return page;
}
async function relink(session, frame) {
  // A link that happens to have an extension parameter must never change imported work.
  const page = await open("Local","?extend=55-0#en");
  await page.click("#resume");
  await page.setInputFiles("#sessionFile",session);
  await page.waitForSelector("#mediaDrop");
  await page.setInputFiles("#relinkMedia",media);
  await page.click("#restore");
  await page.waitForSelector("#workspace");
  assert.equal(Number(await page.inputValue("#playhead")),frame);
  assert.equal(Number(await page.inputValue("#scan")),frame-55+52);
  await page.click("#goCut");
  await page.waitForSelector("#desk");
  return page;
}
async function bounds(page, start, stop, scrub) {
  assert.match(await page.textContent("#current"),/02 \/ 04/);
  assert.match(await page.textContent("#summary"),new RegExp(String(177+stop-start)));
  for (const [id,value] of [["in",start],["out",stop],["scrub",scrub]]) {
    if (value!==undefined) assert.equal(Number(await page.inputValue("#"+id)),value,id);
  }
}
async function download(page,button) {
  const [item] = await Promise.all([page.waitForEvent("download"),page.click(button)]);
  return item;
}
try {
  const original = await relink(file("review.spliceback.json","application/json"),55);
  await bounds(original,52,115);
  await original.close();
  for (const [name,source,frame,start,stop,scrub,lang] of [
    ["earlier",4,55,4,115,0,"zh"], ["later",162,117,52,163,110,"en"],
  ]) {
    const page = await open("Wide","?extend=55-"+source+"#"+lang);
    await page.waitForSelector("#render");
    await bounds(page,start,stop,scrub);
    await page.click("#render");
    await page.waitForSelector("#download:visible, #limit:visible",{timeout:120000});
    assert.ok(await page.isVisible("#download"),await page.textContent("#limit"));
    await (await download(page,"#download")).saveAs(resolve(dir,name+".mp4"));
    await page.click("#goEdit");
    await page.waitForSelector("#workspace");
    assert.equal(Number(await page.inputValue("#playhead")),frame);
    await page.click("#saveSession");
    const saved = await download(page,"#saveProgress");
    const buffer = await readFile(await saved.path());
    const review = JSON.parse(buffer);
    assert.deepEqual(review.trims[1],{before:52-start,after:stop-115});
    await page.click("#goCut");
    await page.waitForSelector("#desk");
    await bounds(page,start,stop,scrub);
    await page.click("#reset");
    await bounds(page,52,115);
    await page.close();
    const restored = await relink({name:saved.suggestedFilename(),mimeType:"application/json",buffer},frame);
    await bounds(restored,start,stop,scrub);
    await restored.close();
    console.log(name+" includes source frame "+source+" in a 288-frame movie. Reopen and reset passed.");
  }
  assert.deepEqual(issues,[]);
} finally { await browser.close(); }
