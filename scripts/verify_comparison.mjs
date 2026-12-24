// Run after building the Wide edition with the two portrait examples.
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const out = resolve(".cache/comparison");
await mkdir(out,{recursive:true});
const editor = pathToFileURL(resolve(process.argv[2] ?? "dist/SpliceBack-Wide.html"));
const browser = await chromium.launch({channel: process.env.TEST_BROWSER || "chrome"});
const issues = [];
const context = await browser.newContext({offline:true,locale:"zh-CN",acceptDownloads:true});
context.on("request",r=>{ if (/^https?:/.test(r.url())) issues.push(r.url()); });
context.on("page",page=>{
  page.on("pageerror", e=>issues.push(e.message));
  page.on("console",m=>{ if (m.type()==="error") issues.push(m.text().slice(0,200)); });
});
try {
  const page = await context.newPage();
  await page.goto(editor.href+"?track=1#zh");
  const offers = page.locator("#fillList li input");
  await offers.first().waitFor({timeout:120000});
  assert.equal(await offers.count(),4);
  for (const check of await offers.all()) await check.check();
  await page.click("#fillApply");
  await page.fill("#playhead","77");
  await page.click("#compareExport");
  assert.equal(await page.locator("#comparePreview").count(),0);
  assert.equal(await page.getAttribute("#compareShot","aria-pressed"),"true");
  assert.match(await page.innerText("#compareRange"),/55.*117/);
  await page.click("#compareStart");
  await page.click("#compareCancel");
  assert.ok(await page.isHidden("#compareSave"));

  async function download(name) {
    await page.click("#compareStart");
    await page.waitForFunction(()=>!document.querySelector("#compareSave").hidden ||
      !document.querySelector("#compareStart").hidden,null,{timeout:90000});
    assert.ok(await page.isVisible("#compareSave"),await page.innerText("#compareStatus"));
    const [file] = await Promise.all([page.waitForEvent("download"),page.click("#compareSave")]);
    assert.equal(file.suggestedFilename(),"SpliceBack-comparison.html");
    const path = resolve(out,name+".html");
    await file.saveAs(path);
    const content = await readFile(path,"utf8");
    assert.doesNotMatch(content,/tracking\.mp4|geese\.mp4|skyline\.mp4|station\.mp4|sourceStart|sourceId|filename/i);
    console.log(name,content.length);
    await page.frameLocator("#comparePreview").locator("#picture[data-frame='0']").waitFor({timeout:10000});
    return path;
  }
  const one = await download("shot");
  await page.click("#compareAll");
  assert.ok(await page.isHidden("#compareSave"));
  const full = await download("edit");
  await page.keyboard.press("Escape");
  await page.click("#compareExport");
  assert.equal(await page.locator("#comparePreview").count(),0);
  assert.equal(await page.getAttribute("#compareShot","aria-pressed"),"true");
  assert.ok(await page.isHidden("#compareSave"));
  await page.close();
  for (const [path,last] of [[one,62],[full,239]]) {
    const p=await context.newPage();
    await p.goto(pathToFileURL(path).href);
    await p.waitForSelector("#picture[data-frame='0']");
    for (const frame of last===62 ? [62,20,0] : [54,55,117,118,184,185,239,0]) {
      await p.fill("#seek",String(frame));
      await p.waitForSelector("#picture[data-frame='"+frame+"']");
    }
    await p.click("#wide");
    assert.equal(await p.inputValue("#amount"),"100");
    await p.click("#portrait");
    assert.equal(await p.inputValue("#amount"),"0");
    await p.setViewportSize({width:320,height:640});
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),320);
    await p.click("#language");
    assert.equal(await p.getAttribute("html","lang"),"en");
    await p.click("#play");
    await p.waitForFunction(()=>Number(document.getElementById("picture").dataset.frame)>3);
    await p.close();
  }
  assert.deepEqual(issues,[]);
  console.log("Verified the selected shot, whole edit, cancellation, preview and both offline downloads.");
} finally {
  await browser.close();
}
