// Run after a Local build. --wide also checks the generated CC0 portrait fixture.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {chromium} from "playwright-core";
import {unzipSync} from "fflate";

const url = pathToFileURL(resolve("dist/SpliceBack-Local.html")).href;
const browser = await chromium.launch({channel:process.env.TEST_BROWSER || "chrome"});
const issues = [];
async function files(paths) {
  return Promise.all(paths.map(async (path,i)=>({
    name:"MOV_"+(1039-11*i)+".mp4", mimeType:"video/mp4", buffer:await readFile(path),
  })));
}
const normal = await files(["demo/moonrise.mp4","demo/legacy/reference.mp4","demo/alpine.mp4","demo/mesa.mp4"]);
const takes = normal.filter((_,i)=>i!==1);

async function open(lang="en",file=url) {
  const page = await browser.newPage({offline:true,acceptDownloads:true});
  page.setDefaultTimeout(60000);
  page.on("request",r=>{ if (/^https?:/i.test(r.url())) issues.push(r.url()); });
  page.on("pageerror",e=>issues.push(e.message));
  await page.addInitScript(()=>{
    window.traffic=[];
    window.Worker=class extends Worker {
      postMessage(msg,...extra) {
        window.traffic.push(msg.discover ? "discover" : msg.chosen ?? "read");
        super.postMessage(msg,...extra);
      }
    };
  });
  await page.goto(file+"#"+lang);
  await page.waitForSelector("#setDrop");
  return page;
}

async function ready(p) {
  await p.waitForSelector('body:is([data-state="ready"],[data-state="error"])');
  assert.equal(await p.getAttribute("body","data-state"),"ready",await p.textContent("#error"));
  await p.waitForSelector("#workspace");
  await p.click("#saveSession");
  const [file] = await Promise.all([p.waitForEvent("download"),p.click("#saveProgress")]);
  return JSON.parse(await readFile(await file.path()));
}
async function finishScan(p) {
  await p.waitForSelector("#chooseEdit[open] #setProgress[hidden]",{state:"attached"});
}
async function ordered(ref,others,wide=false) {
  const p=await open();
  await p.setInputFiles("#refFile",ref);
  await p.setInputFiles("#srcFiles",others);
  await p.click("#start");
  if (wide) {
    await p.waitForSelector("#wideOffer");
    assert.ok(await p.isEnabled("#start"));
    assert.ok(!await p.isChecked("#portrait"));
    await p.click("#wideStart");
  }
  const result=await ready(p);
  await p.close();
  return result;
}
try {
  const expected=await ordered(normal[1],takes);
  assert.equal(expected.edit.segments.length,5);
  const page=await open("zh");
  await page.setInputFiles("#refFile",normal[0]);
  // Closing must preserve the earlier selection and release the decoder.
  await page.setInputFiles("#setFiles",normal);
  await page.locator("#setList input").nth(0).check();
  await finishScan(page);
  assert.equal(await page.textContent("#setName"),normal[0].name);
  assert.ok(await page.isHidden("#setEvidence"));
  await page.keyboard.press("Escape");
  assert.equal(await page.textContent("#refLabel"),normal[0].name);
  assert.equal(await page.getAttribute("#setPreview","src"),null);
  assert.equal(await page.locator("#setList label").count(),0);
  await page.setInputFiles("#setFiles",[normal[0],normal[0]]);
  assert.ok(await page.isVisible("#fileWarning"));
  assert.ok(await page.isHidden("#chooseEdit"));
  await page.setInputFiles("#setFiles",takes);
  await finishScan(page);
  assert.ok(await page.isDisabled("#useSet"));
  assert.equal(await page.locator("#setList :checked").count(),0);
  await page.click("#leaveSet");

  // Drop several files into the single-file field, as on the desktop.
  await page.evaluate(()=>{
    document.querySelector("#setFiles").addEventListener("change",e=>{
      e.stopImmediatePropagation();
      const transfer=new DataTransfer();
      for (const file of e.target.files) transfer.items.add(file);
      document.querySelector("#refDrop").dispatchEvent(new DragEvent("drop",{dataTransfer:transfer}));
    },{once:true,capture:true});
  });
  await page.setInputFiles("#setFiles",normal);
  await finishScan(page);
  assert.equal(await page.textContent("#setName"),normal[1].name);
  assert.match(await page.textContent("#setEvidence"),/3 份/);
  await page.waitForFunction(()=>document.querySelector("#setPreview").readyState>=2);
  await page.setViewportSize({width:320,height:700});
  assert.ok(await page.locator("#chooseEdit").evaluate(d=>d.scrollWidth<=d.clientWidth));
  await page.click("#useSet");
  assert.deepEqual(await ready(page),expected);
  assert.deepEqual(await page.evaluate(()=>window.traffic.slice(-2)),["discover",1]);
  await page.close();

  const override=await open();
  await override.setInputFiles("#setFiles",normal);
  await finishScan(override);
  await override.locator("#setList input").nth(3).check();
  await override.click("#useSet");
  const changed=await ready(override);
  assert.equal(changed.edit.reference.name,normal[3].name);
  assert.deepEqual(changed.edit.sources.map(t=>t.name),normal.slice(0,3).map(t=>t.name));
  await override.close();

  const bad=await open();
  await bad.setInputFiles("#setFiles",[...normal,{name:"bad.mp4",mimeType:"video/mp4",buffer:Buffer.from("unreadable")}]);
  await finishScan(bad);
  await bad.locator("#setList input").nth(1).check();
  await bad.click("#useSet");
  await bad.waitForSelector("#fileReport");
  assert.equal(await bad.locator("#fileDetails li.flagged").count(),1);
  await bad.click("#exclude");
  await bad.click("#start");
  assert.deepEqual(await ready(bad),expected);
  await bad.close();
  console.log("Grouped import, manual choice, abstention, cancel, bad files and saved review equivalence passed.");

  if (process.argv.includes("--wide")) {
    const group=await files(["docs/reveal/takes/station.mp4","docs/reveal/takes/geese.mp4",
      ".cache/wide-demo/offset.mp4","docs/reveal/takes/skyline.mp4"]);
    const wide=await ordered(group[2],group.filter((_,i)=>i!==2),true);
    assert.ok(wide.edit.portrait);
    assert.equal(wide.edit.segments.length,4);
    const p=await open();
    await p.setInputFiles("#setFiles",group);
    await finishScan(p);
    assert.equal(await p.textContent("#setName"),group[2].name);
    assert.ok(await p.isChecked("#setPortrait"));
    assert.match(await p.textContent("#setTip"),/dimensions only/);
    await p.click("#useSet");
    assert.deepEqual(await ready(p),wide);
    await p.close();
    console.log("The two-field landscape hint and one-set portrait selection produce the same four cuts.");
  }
  if (process.argv.includes("--find")) {
    const file=pathToFileURL(resolve("dist/SpliceBack-Find.html")).href;
    const demo=await open("zh",file);
    await finishScan(demo);
    assert.equal(await demo.textContent("#setName"),"MOV_0820.mp4");
    assert.equal(await demo.locator("#setCues button").count(),3);
    for (const [name,first,stop] of [["0867",0,55],["0741",55,118],["0712",118,185]]) {
      await demo.locator("#setCues button").filter({hasText:"MOV_"+name}).click();
      await demo.waitForFunction(([lo,hi])=>{
        const v=document.querySelector("#setPreview");
        return v.paused && !v.seeking && v.readyState>=2 && v.currentTime*24>=lo && v.currentTime*24<hi;
      },[first,stop]);
    }
    const [download]=await Promise.all([demo.waitForEvent("download"),demo.click("#getSet")]);
    const zip=unzipSync(await readFile(await download.path()));
    assert.deepEqual(Object.keys(zip).sort(),["LICENSE.txt","MOV_0712.mp4","MOV_0741.mp4","MOV_0820.mp4","MOV_0867.mp4"]);
    for (const name of Object.keys(zip).filter(f=>f.endsWith(".mp4"))) {
      assert.ok((await readFile(resolve(".cache/find-demo",name))).equals(zip[name]));
    }
    await demo.click("#useSet");
    const {edit}=await ready(demo);
    const names=new Map(edit.sources.map(s=>[s.id,s.name]));
    assert.deepEqual(edit.segments.map(s=>[s.start,s.end,names.get(s.match?.sourceId),s.match?.sourceStart]),[
      [0,55,"MOV_0867.mp4",8],[55,118,"MOV_0741.mp4",52],
      [118,185,"MOV_0712.mp4",9],[185,240,"MOV_0867.mp4",127],
    ]);
    await demo.close();
    console.log("Four-file demo, three source cues, exact cut list and downloadable media passed.");
  }
  assert.deepEqual(issues,[]);
} finally { await browser.close(); }
