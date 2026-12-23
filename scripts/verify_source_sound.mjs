// Run after verify_mix.py make. --pack produces a dedicated Shotcut GUI fixture.
// --demo also tests the optional sound build and saves its actual project ZIP.
import assert from "node:assert/strict";
import {readFile,writeFile} from "node:fs/promises";
import {resolve,join} from "node:path";
import {pathToFileURL} from "node:url";
import {chromium} from "playwright-core";
import {zipSync,unzipSync} from "fflate";

const app = resolve(process.env.SPLICEBACK_BUILD || "dist");
const mix = resolve(".cache/mix");
const names = ["moonrise.mp4","mesa.mp4","alpine.mp4"];
const browser = await chromium.launch({channel:"chrome",args:["--mute-audio"]});
const errors = [];
async function open(name,locale="en-US",width=1366) {
  const page = await browser.newPage({offline:true,locale,viewport:{width,height:800}});
  page.setDefaultTimeout(20000);
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(!/^(file|blob|data):/.test(r.url())) errors.push(r.url());});
  await page.goto(pathToFileURL(join(app,"SpliceBack-"+name+".html")).href);
  await page.waitForSelector("#desk");
  return page;
}
async function load(p,folder,files,ref="成片 & mix.mp4") {
  await p.click("#open");
  await p.setInputFiles("#finished",join(folder,ref));
  await p.setInputFiles("#takes",files);
  await p.click("#pick .primary");
  await p.waitForSelector("#busy",{state:"hidden"});
  assert.ok(await p.isHidden("#problem"),await p.textContent("#error"));
}
const muted = p=>p.locator("#picture").evaluate(v=>v.muted);
async function project(p,audio) {
  await p.click("#project");
  const box = p.locator("#takeSound");
  assert.ok(!(await box.isChecked()));
  if (audio) await box.check();
  const [out] = await Promise.all([p.waitForEvent("download"),p.click("#save")]);
  const data = await readFile(await out.path());
  const files = unzipSync(data);
  const xml = Buffer.from(files["recut.mlt"]).toString();
  assert.doesNotMatch(xml,/playlist1|reference\.mp4|成片/);
  if (audio) {
    assert.match(xml,/name="astream">0</);
    assert.doesNotMatch(xml,/hide="audio"|audio_index/);
  } else {
    assert.match(xml,/hide="audio"/);
    assert.doesNotMatch(xml,/name="astream"/);
  }
  return {data,files,xml};
}
async function fixtures() {
  const page = await open("Cut");
  await page.click("#project");
  await page.getByText(/These takes have no audio tracks/).waitFor();
  assert.ok(await page.isHidden("#takeChoice"));
  await page.keyboard.press("Escape");
  for (const [name,first] of [["stereo24",14],["mono2997",2]]) {
    const folder = join(mix,name);
    await load(page,folder,names.map(n=>join(folder,n)));
    await page.locator(".tile").last().click();
    await page.waitForSelector("#hearTake");
    assert.ok(await muted(page));
    await page.click("#hearTake");
    await page.click("#bring");
    assert.equal(await page.inputValue("#in"),String(first));
    assert.equal(await muted(page),false);
    await project(page,false);
    const {files} = await project(page,true);
    assert.deepEqual(Object.keys(files).sort(),["recut.csv","recut.mlt"]);
    await writeFile(join(folder,"recut.mlt"),files["recut.mlt"]);
    if (name==="stereo24") {
      if (process.argv.includes("--pack")) {
        const kit = {"recut.mlt":files["recut.mlt"]};
        for(const n of names) kit[n]=await readFile(join(folder,n));
        await writeFile(".cache/SpliceBack-source.zip",zipSync(kit,{level:0,mtime:new Date(2026,0,1)}));
      }
      await page.click("#reset");
      await page.click("#inMinus");
      await page.click("#outMinus");
      const slip = await project(page,true);
      assert.match(slip.xml,/in="61" out="116"/);
      await writeFile(join(folder,"slip-source.mlt"),slip.files["recut.mlt"]);
    }
    await page.locator(".tile").first().click();
    assert.ok(await muted(page));
    await page.click("#goEdit");
    await page.click("#goCut");
    await page.waitForSelector("#hearTake");
    assert.ok(await muted(page));
    await project(page,false);
    console.log(name,"preview and Shotcut sound are independently opt-in.");
    page.once("dialog",d=>d.accept());
  }

  // These takes hold the correct pictures but incompatible audio.
  const folder = join(mix,"stereo24");
  for (const [name,reason] of [["short",/timing/],["dual",/more than one/],["surround",/mono or stereo/],["trimmed",/timing/]]) {
    await load(page,folder,[join(folder,name+".mp4")]);
    await page.click("#project");
    await page.locator("#takeNote").filter({hasText:reason}).waitFor();
    assert.ok((await page.textContent("#takeNote")).includes(name+".mp4"));
    assert.ok(await page.isHidden("#takeChoice") && await page.isHidden("#hearTake"));
    await page.keyboard.press("Escape");
    await project(page,false);
  }
  console.log("Short, multitrack, surround and edited tracks keep a usable silent export.");
  await page.close();
}

try {
  if (!process.argv.includes("--demo-only")) await fixtures();
  if (process.argv.includes("--demo") || process.argv.includes("--demo-only")) {
    const p = await open("Sound","zh-CN",390);
    await p.waitForSelector("#hearTake");
    const original = await project(p,true);
    await writeFile(".cache/SpliceBack-bridge.zip",original.data);
    await p.click("#hearTake");
    await p.click("#bring");
    await p.waitForFunction(()=>!document.querySelector("#picture").paused);
    assert.ok(!await muted(p));
    p.once("dialog",d=>d.dismiss());
    assert.ok(await p.evaluate(()=>{
      document.querySelector("#demo").click();
      return document.querySelector("#picture").paused;
    }), "Pause the take before the replacement prompt");
    assert.equal(await p.inputValue("#in"),"14");
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390);
    const {data,files} = await project(p,true);
    for(const n of names) assert.deepEqual(Buffer.from(files[n]),await readFile(join(".cache/road-sound",n)));
    await writeFile(".cache/road-sound/recut.mlt",files["recut.mlt"]);
    await writeFile(".cache/SpliceBack-horn.zip",data);
    await p.click("#project");
    assert.ok(!await p.isChecked("#takeSound"));
    assert.match(await p.textContent("#takeChoice"),/使用原片同期声/);
    await p.keyboard.press("Escape");
    await p.click("#saveSession");
    assert.match(await p.textContent("#sampleHint"),/SpliceBack-Sound/);
    const [checkpoint] = await Promise.all([p.waitForEvent("download"),p.click("#saveProgress")]);
    assert.equal(checkpoint.suggestedFilename(),"road-trip-sound.spliceback.json");
    const path = await checkpoint.path();
    const folder = resolve("demo");
    await load(p,folder,names.map(name=>join(folder,name)),"reference.mp4");
    await p.click("#demo");
    await p.waitForSelector("#desk");
    await p.click("#open");
    assert.equal(await p.inputValue("#finished"),"");
    assert.equal(await p.inputValue("#takes"),"");
    await p.setInputFiles("#session",path);
    await p.click("#pick .primary");
    await p.waitForSelector("#busy",{state:"hidden"});
    assert.equal(await p.inputValue("#in"),"14");
    await p.waitForSelector("#hearTake");
    assert.ok(await muted(p));
    const silent = await open("Cut");
    await silent.click("#open");
    await silent.setInputFiles("#session",path);
    await silent.click("#pick .primary");
    await silent.waitForSelector("#problem");
    assert.match(await silent.textContent("#error"),/same exercise/);
    await silent.click("#goEdit");
    await silent.click("#open");
    await silent.click("#resume");
    await silent.setInputFiles("#sessionFile",path);
    await silent.click("#reopenSample");
    await silent.locator("#sessionError").filter({hasText:"same exercise"}).waitFor();
    await silent.close();
    await p.close();
    console.log("Saved the Chinese road trip demo with its three sound-bearing takes.");
  }
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }
