// Run after building the Wide edition. The downloaded videos also feed verify_reframe.py.
import assert from "node:assert/strict";
import { unzipSync, strFromU8 } from "fflate";
import { mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const out = resolve(".cache/reframe");
await mkdir(out,{recursive:true});
const page = pathToFileURL(resolve(process.argv[2] ?? "dist/SpliceBack-Wide.html"));
const browser = await chromium.launch({channel: process.env.TEST_BROWSER || "chrome"});
const errors = [];
const p = await browser.newPage({offline:true,locale:"zh-CN",acceptDownloads:true,viewport:{width:1366,height:810}});
p.on("request",r=>{ if (/^https?:/.test(r.url())) errors.push(r.url()); });
p.on("pageerror", e=>errors.push(e.message));
p.on("console",m=>{ if (m.type()==="error") errors.push(m.text().slice(0,200)); });
const click = id=>p.click("#"+id,{timeout:5500});
async function download(id,name) {
  const [file] = await Promise.all([p.waitForEvent("download",{timeout:8000}),click(id)]);
  await file.saveAs(resolve(out,name));
}
async function movie(name,frames) {
  await click("panMake");
  await p.waitForFunction(()=>document.querySelector("#panWork").hidden,null,{timeout:90000});
  assert.ok(await p.isVisible("#panSave"),await p.innerText("#panStatus"));
  await p.waitForFunction(()=>document.querySelector("#panMovie").readyState>=2);
  assert.deepEqual(await p.locator("#panMovie").evaluate(v=>[v.videoWidth,v.videoHeight,Math.round(v.duration*24)]),
    [360,640,frames]);
  await download("panSave",name+".mp4");
}
try {
  await p.goto(page.href+"?track=1#zh");
  const boxes=p.locator("#fillList li input");
  await boxes.first().waitFor({timeout:120000});
  assert.equal(await boxes.count(),4);
  for (const box of await boxes.all()) await box.check();
  await click("fillApply");
  await p.fill("#playhead","55");
  await click("reframeOpen");
  await p.waitForFunction(()=>{
    const c=document.querySelector("#panTall");
    return c.getContext("2d").getImageData(c.width/2,c.height/2,1,1).data[3]>0;
  },null,{timeout:7000});
  assert.equal(await p.inputValue("#panShot"),"1");
  assert.equal(await p.inputValue("#panX"),"197");
  await p.locator("#panWide").click({position:{x:5,y:30}});
  assert.equal(await p.inputValue("#panX"),"0");
  await click("panNext");
  assert.equal(await p.inputValue("#panX"),"0");
  await click("panPrev");
  await click("panPin");
  assert.equal(await p.inputValue("#panX"),"197");
  await p.fill("#panSlider","540");
  await p.fill("#panFrame","62");
  assert.equal(await p.inputValue("#panX"),"540");
  await p.fill("#panX","720");
  await p.locator("#panX").blur();
  await p.fill("#panFrame","31");
  assert.equal(await p.inputValue("#panX"),"630");
  assert.equal(await p.locator("#panTicks i").count(),2);
  await p.selectOption("#panShot","2");
  assert.equal(await p.locator("#panTicks i").count(),0);
  await p.selectOption("#panShot","1");
  assert.equal(await p.inputValue("#panX"),"540");

  await click("panMake");
  await click("panStop");
  assert.ok(await p.isHidden("#panSave"));
  await movie("shot",63);
  await click("panAll");
  assert.ok(await p.isHidden("#panResult"));
  await download("panMlt","reframed.zip");
  const zip=unzipSync(await readFile(resolve(out,"reframed.zip")));
  assert.deepEqual(Object.keys(zip).filter(n=>n.endsWith(".mp4")).sort(),["geese.mp4","skyline.mp4","station.mp4"]);
  const project=strFromU8(zip["portrait.mlt"]);
  assert.ok(!project.includes("tracking.mp4"));
  for (const [at,pos] of [[55,540],[117,720]]) {
    const key=new RegExp(at+"=(-?[0-9.]+) ").exec(project);
    assert.ok(key && Math.abs(Number(key[1])+pos*360/404)<1e-5);
  }
  await movie("whole",240);
  await click("panReset");
  assert.ok(await p.isHidden("#panSave"));
  assert.equal(await p.inputValue("#panX"),"197");
  await p.fill("#panSlider","540");
  await p.keyboard.press("Escape");
  await p.waitForSelector("#reframe",{state:"hidden"});
  await click("lang");
  await click("reframeOpen");
  assert.equal(await p.inputValue("#panX"),"197");
  assert.equal(await p.locator("#panTicks i").count(),0);
  assert.ok(await p.isHidden("#panSave"));
  await p.setViewportSize({width:320,height:640});
  assert.ok(await p.locator("#reframe").evaluate(d=>d.scrollWidth<=d.clientWidth));
  await p.goto(page.href+"?reframe=1#en");
  await p.waitForSelector("#reframe[open] #panShot");
  assert.equal(await p.inputValue("#panShot"),"1");
  assert.equal(await p.inputValue("#panX"),"317");
  await click("panDemo");
  assert.equal(await p.inputValue("#panX"),"720");
  await p.fill("#panFrame","62");
  assert.equal(await p.inputValue("#panX"),"680");
  await click("panReset");
  assert.equal(await p.inputValue("#panX"),"317");
  assert.deepEqual(errors,[]);
  console.log("Verified two position keys, interpolation, shot boundaries, cancellation, both portrait exports and a clean reopen.");
} finally {
  await browser.close();
}
