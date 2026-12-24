// Run by scripts/field/check_motion.py on the same silent camera files
// encoded on different time grids. The editor never sees the cut list.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const [ntsc, pal, thirty] = process.argv.slice(2);
const clip = async (dir, name, from="mesa.mp4") => ({
  name, mimeType:"video/mp4", buffer:await readFile(resolve(dir,from)),
});
const takes = [
  await clip(ntsc,"雪峰.mp4","alpine.mp4"), await clip(pal,"camera-B.mp4"),
  await clip(thirty,"camera-C.mp4"), await clip(ntsc,"山顶.mp4"),
];
const bad = {name:"damaged.mp4", mimeType:"video/mp4",buffer:Buffer.from("no movie here")};
const editor = pathToFileURL(resolve("dist/SpliceBack-Local.html")).href;
const browser = await chromium.launch({channel:"chrome"});
try {
  const page = await browser.newPage({offline:true,locale:"zh-CN",viewport:{width:320,height:568}});
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("request", r => { if (/^https?:/i.test(r.url())) errors.push(r.url()); });

  async function seeReport() {
    await page.waitForSelector("#checkTitle:focus");
    assert.ok(await page.evaluate(() => {
      const first = document.querySelector("#fileDetails li.flagged")?.getBoundingClientRect();
      return document.documentElement.scrollWidth<=innerWidth && first?.top>=0 && first.bottom<=innerHeight;
    }), "First problem should be in view");
  }
  const names = () => page.locator("#fileDetails button").evaluateAll(items =>
    items.map(item=>item.parentElement.querySelector("strong").textContent));

  await page.goto(editor);
  await page.setInputFiles("#refFile",resolve(ntsc,"wide.mp4"));
  await page.setInputFiles("#srcFiles",takes);
  await page.click("#start");
  await seeReport();
  assert.equal(await page.locator("#fileDetails li.flagged").count(),2);
  assert.match(await page.innerText("#fileDetails li:first-child"),/29\.97 fps/);
  assert.match(await page.innerText("#fileDetails li:nth-child(2)"),/25 fps/);
  assert.match(await page.innerText("#fileDetails li:nth-child(3)"),/30 fps/);
  await page.click("#lang");
  assert.match(await page.innerText("#fileDetails li:nth-child(2)"),/differs/);
  await page.click("#exclude");
  const good = ["雪峰.mp4","山顶.mp4"];
  assert.deepEqual(await names(),good);
  await page.click("#restoreTakes");
  assert.deepEqual(await names(),["camera-B.mp4","camera-C.mp4",...good]);
  await page.click("#fileDetails li.flagged button");
  assert.deepEqual(await names(),["camera-C.mp4",...good]);
  await page.click("#exclude");
  await page.click("#start");
  await page.waitForSelector("#workspace");
  assert.equal(await page.locator("#shots button").count(),2);

  // A check is read-only. Replacing an unsaved project is still a separate decision.
  await page.click("#next");
  await page.click("#next");
  await page.click("#split");
  assert.equal(await page.locator("#shots button").count(),3);
  await page.click("#open");
  await page.setInputFiles("#srcFiles",[bad,takes[2]]);
  await page.click("#inspect");
  await seeReport();
  assert.match(await page.innerText("#fileDetails li.flagged"),/damaged.mp4/);
  await page.click("#start");
  await page.click("#keep");
  await page.waitForSelector("#input[open]");
  await page.keyboard.press("Escape");
  await page.waitForSelector("#workspace");
  assert.equal(await page.locator("#shots button").count(),3);
  assert.ok(await page.isVisible("#changed"));
  await page.click("#open");
  await page.click("#start");
  await page.click("#replace");
  await page.waitForSelector('#notice');
  assert.ok(await page.isVisible("#changed"));
  assert.equal(await page.locator("#shots button").count(),3);
  await page.click("#retry");
  await seeReport();
  await page.click("#exclude");
  assert.deepEqual(await names(),good);
  await page.keyboard.press("Escape");
  await page.click("#undo");
  assert.equal(await page.locator("#shots button").count(),2);
  await page.close();

  const portrait = await browser.newPage({offline:true,locale:"en-US",viewport:{width:1366,height:768}});
  portrait.on("pageerror",e=>errors.push(e.message));
  portrait.on("request", r=>{ if (/^https?:/i.test(r.url())) errors.push(r.url()); });
  await portrait.goto(editor+"?portrait=1");
  await portrait.setInputFiles("#refFile",resolve(ntsc,"moving.mp4"));
  const many = Array.from({length:9}, (_,i)=>({...takes[0],name:"take-"+i+".mp4"}));
  many[5] = await clip(ntsc,"wrong.mp4","moving.mp4");
  await portrait.setInputFiles("#srcFiles",many);
  await portrait.click("#start");
  await portrait.waitForSelector("#checkTitle:focus");
  const first = portrait.locator("#fileDetails li:nth-child(2)");
  assert.match(await first.innerText(),/wrong\.mp4[\s\S]*360 × 640[\s\S]*16:9/);
  assert.ok(await first.evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight));
  await portrait.uncheck("#portrait");
  assert.equal(await portrait.locator("#fileDetails li.flagged").count(),0);
  assert.deepEqual(errors,[]);
  console.log("Mixed 25, 29.97 and 30 fps, damaged file, nine-take portrait batch, undo and retained edits passed.");
} finally { await browser.close(); }
