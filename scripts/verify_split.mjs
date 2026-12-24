// Run after npm run build -- --local-only --find. With --mix, use the
// existing verify_mix.py fixtures to check one continuous AAC timeline.
import assert from "node:assert/strict";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { unzipSync } from "fflate";

const browser = await chromium.launch({channel:process.env.TEST_BROWSER || "chrome"});
const issues = [];
const folder = resolve(".cache/split-output");
const local = pathToFileURL(resolve("dist/SpliceBack-Local.html")).href;
const sample = pathToFileURL(resolve("dist/SpliceBack-Split.html")).href;
async function open(site,lang) {
  const page = await browser.newPage({offline:true,acceptDownloads:true,locale:"en-US"});
  page.setDefaultTimeout(30000);
  page.on("pageerror",e=>issues.push(e.message));
  page.on("request",r=>{ if (/^https?:/.test(r.url())) issues.push(r.url()); });
  await page.goto(site+"#"+lang);
  await page.waitForSelector("#launch");
  return page;
}
async function ready(page) {
  await page.waitForSelector("#sceneWork:visible,#sceneBusy:visible #sceneProgress[hidden]",{state:"attached"});
  assert.ok(await page.isVisible("#sceneWork"),await page.textContent("#sceneStage"));
}
async function cuts(page) {
  return page.locator("#sceneList option:not(:disabled)").evaluateAll(options=>options.map(o=>+o.value));
}
async function at(page,n) {
  assert.equal(await page.inputValue("#sceneFrame"),String(n));
  await page.waitForFunction(n=>["sceneBefore","sceneAfter"].every((id,i)=>{
    const v=document.getElementById(id);
    return !v.error && v.readyState>=2 && !v.seeking && v.paused && Math.floor(v.currentTime*24)===n+i-1;
  }),n);
}
async function download(page,id) {
  const [file]=await Promise.all([page.waitForEvent("download"),page.click("#"+id)]);
  return readFile(await file.path());
}
async function timeline(page,ext) {
  await page.selectOption("#sceneFormat",ext);
  const file=await download(page,"sceneExport");
  if (await page.isVisible("#sceneKitNote")) return Buffer.from(unzipSync(file)["shots."+ext]).toString();
  return file.toString();
}
async function checkProgress() {
  const file=".cache/find-demo/MOV_0820.mp4";
  const first=await open(local,"en");
  await first.setInputFiles("#singleFile",file);
  await ready(first);
  await first.click("#sceneNext");
  await first.click("#sceneForward");
  await first.click("#sceneMove");
  const plain=await download(first,"sceneSave");
  await first.click("#sceneReorder");
  await first.click("#orderFirst");
  await first.click("#orderCards button:last-child");
  const saved=await download(first,"sceneSave");
  const csv=await timeline(first,"csv");
  const mlt=await timeline(first,"mlt");
  assert.deepEqual(JSON.parse(saved).progress,{cuts:[55,119,185],frame:119,layout:{order:[2,0,1,3],selected:3}});
  await first.close();

  // A fresh link to the reorder exercise has no changes to discard.
  const exercise=await open(sample+"?order=1","en");
  await exercise.waitForSelector("#orderCards button");
  await exercise.setInputFiles("#sceneInput",{name:"cross-window.cuts.json",mimeType:"application/json",buffer:saved});
  await exercise.waitForFunction(()=>document.getElementById("sceneNotice").textContent.includes("Loaded the saved"));
  assert.equal(await timeline(exercise,"csv"),csv);
  await exercise.click("#sceneClose");
  assert.ok(await exercise.isHidden("#scenes"));
  await exercise.close();

  // A new, offline browser context has no access to the previous tab.
  const page=await open(local,"zh");
  await page.setInputFiles("#singleFile",file);
  await ready(page);
  async function load(buffer,expected,confirm) {
    if (confirm!==undefined) page.once("dialog",d=>confirm?d.accept():d.dismiss());
    const [picker]=await Promise.all([page.waitForEvent("filechooser"),page.click("#sceneOpen")]);
    await picker.setFiles({name:"SpliceBack.cuts.json",mimeType:"application/json",buffer});
    await page.waitForFunction(expected=>!document.getElementById("sceneOpen").disabled &&
      (expected?document.getElementById("sceneNotice").textContent.includes(expected):
        document.getElementById("sceneNotice").hidden),expected);
  }
  await load(saved,"已载入");
  assert.deepEqual(await cuts(page),[55,119,185]);
  assert.equal(await page.locator("#orderCards button[aria-pressed=true] b").textContent(),"镜头 04");
  assert.ok(await page.isDisabled("#orderUndo"));
  assert.equal(await timeline(page,"csv"),csv);
  assert.equal(await timeline(page,"mlt"),mlt);
  await page.click("#orderEarlier");
  const modified=await timeline(page,"csv");
  assert.notEqual(modified,csv);
  const wrong={...JSON.parse(saved),sha256:"0".repeat(64)};
  await load(Buffer.from(JSON.stringify(wrong)),"不符");
  await load(Buffer.from("{"),"cuts.json");
  await load(plain,"",false);
  assert.equal(await timeline(page,"csv"),modified);
  await page.click("#orderUndo");
  assert.equal(await timeline(page,"csv"),csv);
  await page.click("#orderBack");
  await page.click("#orderLeave");
  await page.click("#sceneClose");
  assert.ok(await page.isVisible("#sceneDiscard"),"resetting a restored order must warn");
  await page.click("#sceneKeep");
  await load(plain,"已载入",true);
  await at(page,119);
  assert.ok(await page.isDisabled("#sceneUndo"));
  assert.ok(await page.isHidden("#orderWork"));
  assert.deepEqual(await cuts(page),[55,119,185]);
  await page.click("#sceneClose");
  assert.ok(await page.isHidden("#scenes"),"no changes after loading");
  await page.close();
  console.log("Offline cuts, order, cursor, selection, identical CSV/MLT, mismatch, cancellation and reset verified.");
}
async function reorder(page,name,shots) {
  await page.click("#sceneReorder");
  const cards = page.locator("#orderCards button");
  assert.equal(await cards.count(),shots);
  const order = ()=>cards.evaluateAll(nodes=>nodes.map(node=>Number(node.querySelector("b").textContent.slice(-2))));
  const original = Array.from({length:shots},(_,i)=>i+1);
  const moved = [2,1,...original.slice(2)];
  if (name==="shots") {
    assert.equal(await cards.nth(1).getAttribute("aria-pressed"),"true");
    await page.click("#orderLater");
    assert.deepEqual(await order(),[1,3,2,4]);
    await page.click("#orderEarlier");
    assert.deepEqual(await order(),original);
    await cards.last().dragTo(cards.first());
    assert.deepEqual(await order(),[4,1,2,3]);
    await page.click("#orderUndo");
    assert.deepEqual(await order(),original);
    // Start, cancel, and reorder mid-render without waiting for the
    // encoder. A result from an obsolete worker must not become available.
    await page.evaluate(()=>{
      for (const id of ["orderRender","orderCancel","orderRender","orderFirst"]) document.getElementById(id).click();
    });
    assert.ok(await page.isHidden("#orderProgress"));
    assert.ok(await page.isHidden("#orderSave"));
    await page.click("#orderUndo");
    await page.setViewportSize({width:320,height:710});
    assert.ok(await page.locator("#scenes").evaluate(d=>d.scrollWidth<=d.clientWidth));
    assert.ok(await cards.evaluateAll(nodes=>nodes.every(c=>c.scrollWidth<=c.clientWidth && c.lastElementChild.getBoundingClientRect().bottom<=c.getBoundingClientRect().bottom)));
    await page.setViewportSize({width:1160,height:820});
    await cards.nth(1).click();
  }
  await page.click("#orderFirst");
  assert.deepEqual(await order(),moved);
  await page.click("#orderBack");
  assert.ok(await page.isVisible("#orderReset"));
  await page.click("#orderStay");
  const mlt = await timeline(page,"mlt");
  await writeFile(resolve(folder,name+"-reordered.mlt"),mlt);
  if (name!=="shots") {
    assert.ok((await page.textContent("#sceneAudio")).includes("A1"));
    assert.match(mlt,/<entry producer="mix" in="0" out="239"/);
  }
  await page.click("#orderRender");
  await page.waitForSelector("#orderSave:visible,#orderRender:visible");
  assert.ok(await page.isVisible("#orderSave"),await page.textContent("#orderHint"));
  await page.waitForFunction(()=>document.getElementById("orderVideo").readyState>=2);
  await writeFile(resolve(folder,name+"-silent.mp4"),await download(page,"orderSave"));
  await page.keyboard.press("Escape");
  assert.ok(await page.isVisible("#sceneDiscard"));
  await page.click("#sceneKeep");
  await page.click("#orderLater");
  assert.ok(await page.isHidden("#orderSave"));
  assert.equal(await page.getAttribute("#orderVideo","src"),null);
  await page.click("#orderUndo");
  assert.deepEqual(await order(),moved);
  await page.click("#orderBack");
  await page.click("#orderLeave");
  assert.ok(await page.isVisible("#sceneReview"));
  await page.click("#sceneReorder");
  assert.deepEqual(await order(),original);
  await page.click("#orderBack");
}
const boundaries = [55,118,185];
try {
  await mkdir(folder,{recursive:true});
  await checkProgress();
  const p=await open(sample,"zh");
  await ready(p);
  assert.deepEqual(await cuts(p),boundaries);
  assert.match(await p.textContent("#sceneCount"),/3 个剪点/);
  await at(p,55);
  await p.click("#sceneNext");
  await at(p,118);
  await p.keyboard.press("Shift+ArrowRight");
  await at(p,185);
  await p.selectOption("#sceneList","55");
  await p.click("#sceneBack");
  await at(p,54);
  await p.click("#sceneMove");
  assert.deepEqual(await cuts(p),[54,118,185]);
  await p.click("#sceneToggle");
  assert.deepEqual(await cuts(p),[118,185]);
  await p.click("#sceneClose");
  assert.ok(await p.isVisible("#sceneDiscard"));
  await p.click("#sceneKeep");
  await p.click("#sceneForward");
  await p.click("#sceneToggle");
  assert.deepEqual(await cuts(p),boundaries);
  await p.click("#sceneUndo");
  await p.click("#sceneUndo");
  await p.click("#sceneUndo");
  assert.deepEqual(await cuts(p),boundaries);
  await p.setViewportSize({width:320,height:710});
  assert.ok(await p.locator("#scenes").evaluate(d=>d.scrollWidth<=d.clientWidth));
  const sampleZip=await download(p,"sceneExport");
  const zip=unzipSync(sampleZip);
  await writeFile(resolve(folder,"SpliceBack-shots.zip"),sampleZip);
  assert.deepEqual(Object.keys(zip).sort(),["LICENSE.txt","MOV_0820.mp4","shots.csv","shots.mlt"]);
  const movie = await readFile(".cache/find-demo/MOV_0820.mp4");
  assert.ok(movie.equals(zip["MOV_0820.mp4"]));
  for (const [name,data] of Object.entries(zip)) await writeFile(resolve(folder,name),data);
  const mlt=await timeline(p,"mlt");
  assert.equal(mlt,Buffer.from(zip["shots.mlt"]).toString());
  assert.deepEqual([...mlt.matchAll(/<entry producer="chain0" in="(\d+)" out="(\d+)"\/>/g)]
    .map(a=>[+a[1],+a[2]]).slice(-4),[[0,54],[55,117],[118,184],[185,239]]);
  assert.ok(!mlt.includes('id="mix"'));
  assert.equal((await timeline(p,"xml")).match(/<clipitem /g).length,4);
  const otio=JSON.parse(await timeline(p,"otio"));
  assert.equal(otio.tracks.children.length,1);
  assert.deepEqual(otio.tracks.children[0].children.map(c=>c.source_range.start_time.value),[0,...boundaries]);
  await p.setViewportSize({width:1160,height:820});
  await at(p,54);
  await p.click("#sceneForward");
  await at(p,55);
  await reorder(p,"shots",4);
  assert.equal(await timeline(p,"mlt"),mlt);
  const [picker]=await Promise.all([p.waitForEvent("filechooser"),p.click("#sceneOwn")]);
  await picker.setFiles({name:"a & b.mp4",mimeType:"video/mp4",buffer:movie});
  await ready(p);
  assert.deepEqual(await cuts(p),boundaries);
  assert.ok(await p.isHidden("#sceneKitNote"));
  assert.match(await timeline(p,"mlt"),/a &amp; b.mp4/);
  await p.click("#sceneToggle");
  await p.keyboard.press("Escape");
  await p.click("#sceneLeave");
  assert.equal(await p.getAttribute("#sceneAfter","src"),null);
  await p.close();

  const jump=await open(sample+"?order=1","en");
  await jump.waitForSelector("#orderCards button");
  assert.equal(await jump.locator("#orderCards button").count(),4);
  assert.ok(await jump.isEnabled("#orderFirst"));
  await jump.click("#orderBack");
  await at(jump,55);
  await jump.close();

  const page=await open(local,"en");
  assert.ok(await page.isHidden("#singleAgain"));
  await page.setInputFiles("#setFiles",{name:"only-one.mp4",mimeType:"video/mp4",buffer:movie});
  await ready(page);
  assert.deepEqual(await cuts(page),boundaries);
  assert.ok(await page.isHidden("#sceneKitNote"));
  await page.click("#sceneClose");
  await page.setInputFiles("#refFile",".cache/find-demo/MOV_0820.mp4");
  await page.click("#singleOpen");
  await ready(page);
  await page.click("#sceneNext");
  await page.keyboard.press("ArrowRight");
  await page.click("#sceneMove");
  await page.click("#sceneReorder");
  await page.click("#orderFirst");
  assert.match(await timeline(page,"csv"),/0,66,kept,"MOV_0820.mp4",119,185,/);
  await page.click("#orderBack");
  await page.click("#orderLeave");
  assert.deepEqual(await cuts(page),[55,119,185]);
  const csv=await timeline(page,"csv");
  assert.deepEqual(csv.trim().split(/\r?\n/).slice(1).map(line=>line.split(",").slice(0,3)),
    [["0","55","kept"],["55","119","kept"],["119","185","kept"],["185","240","kept"]]);
  await page.keyboard.press("Escape");
  assert.ok(await page.isVisible("#sceneDiscard"));
  await page.click("#sceneLeave");
  assert.equal(await page.textContent("#refLabel"),"MOV_0820.mp4");
  await page.setInputFiles("#singleFile",{name:"broken.mp4",mimeType:"video/mp4",buffer:Buffer.from("not media")});
  await page.waitForSelector("#sceneBusy:visible #sceneProgress[hidden]",{state:"attached"});
  assert.ok(await page.isHidden("#sceneWork"));
  await page.click("#sceneClose");
  await page.setInputFiles("#singleFile",".cache/find-demo/MOV_0712.mp4");
  await ready(page);
  assert.deepEqual(await cuts(page),[]);
  assert.ok(await page.isHidden("#sceneReorder"));
  assert.ok(await page.isDisabled("#sceneNext"));
  await page.click("#sceneToggle");
  assert.deepEqual(await cuts(page),[1]);
  await page.click("#sceneReorder");
  await page.click("#orderFirst");
  assert.match(await timeline(page,"mlt"),/<entry producer="chain0" in="0" out="0"\/>/);
  await page.click("#orderUndo");
  await page.click("#orderBack");
  await page.click("#sceneUndo");
  await page.click("#sceneClose");
  if (process.argv.includes("--jumps")) {
    await page.setInputFiles("#singleFile",".cache/split-checks/station-jumps.mp4");
    await ready(page);
    assert.deepEqual(await cuts(page),[36]);
    assert.equal((await timeline(page,"csv")).trim().split(/\r?\n/).length,3);
    await page.click("#sceneSuggest");
    await at(page,72);
    await page.click("#sceneToggle");
    assert.deepEqual(await cuts(page),[36,72]);
    await page.click("#sceneSuggest");
    await at(page,108);
    await page.click("#sceneToggle");
    assert.ok(await page.isHidden("#sceneSuggest"));
    assert.deepEqual(await cuts(page),[36,72,108]);
    await timeline(page,"mlt");
    await page.click("#sceneClose");
    await page.click("#sceneLeave");
  }
  if (process.argv.includes("--mix")) {
    for (const name of ["stereo24","mono2997"]) {
      await page.setInputFiles("#singleFile",resolve(".cache/mix",name,"成片 & mix.mp4"));
      await ready(page);
      const mlt=await timeline(page,"mlt");
      assert.match(mlt,/name="shotcut:audio">1/);
      assert.match(mlt,/name="resource">成片 &amp; mix.mp4/);
      assert.equal((mlt.match(/<entry producer="mix"/g)||[]).length,2); // bin and continuous A1
      const otio=JSON.parse(await timeline(page,"otio"));
      assert.equal(otio.tracks.children[1].kind,"Audio");
      assert.equal(otio.tracks.children[1].children.length,1);
      assert.deepEqual(await cuts(page),[42,94,142,184]);
      await writeFile(resolve(folder,name+".mlt"),mlt);
      await reorder(page,name,5);
      await page.click("#sceneClose");
    }
  }
  await page.close();
  assert.deepEqual(issues,[]);
  console.log("Single-file import, review, move/add/remove, drag, reorder, cancel, silent MP4, undo, four formats, discard and sample bundle passed.");
} finally { await browser.close(); }
