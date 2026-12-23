/** Open the shipped HTML offline and inspect actual media seeks and downloaded projects. */
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { unzipSync } from "fflate";

const root = new URL("../",import.meta.url);
const file = path=>fileURLToPath(new URL(path,root));
const pack = process.argv[2] === "--pack";
const html = (!pack && process.argv[2]) || new URL("dist/SpliceBack-Audio.html",root).href;
const browser = await chromium.launch({channel:"chrome"});
const issues = [];
try {
  for (const width of (pack ? [1360] : [1360, 850, 390, 320])) {
    const page = await browser.newPage({viewport:{width,height:850},locale:width===390?"zh-CN":"en-US",
      offline:true,hasTouch:width<500});
    page.setDefaultTimeout(10000);
    page.on("request",r=>{if(!/^(file:|blob:|data:)/.test(r.url()))issues.push(r.url());});
    page.on("pageerror",error=>issues.push(error.message));
    const clips=page.locator("#rows button");
    const ready=async()=>{
      await page.waitForSelector("#result:visible");
      await page.waitForFunction(()=>Array.from(document.querySelectorAll("audio,video")).every(e=>e.readyState>=2));
      assert.equal(await page.locator("#alert").textContent(),"");
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    };
    async function verifyFrame(out,source) {
      assert.equal(await page.inputValue("#seek"),String(out));
      await page.waitForFunction(expected=>{
        const v=document.querySelector("video");
        const a=document.querySelector("audio");
        return !v.seeking && v.readyState>=2 && v.muted && v.paused && a.paused
          && Math.abs(v.currentTime*24-expected[1]-.5)<.01 && Math.abs(a.currentTime*24-expected[0])<.01;
      },[out,source]);
    }
    async function download(expected) {
      await page.click("#export");
      const [item]=await Promise.all([page.waitForEvent("download"),page.click("#save")]);
      assert.equal(item.suggestedFilename(),expected);
      return readFile(await item.path());
    }
    await page.goto(html);
    await ready();
    assert.equal(await clips.count(),4);
    await verifyFrame(0,0);
    if (width===1360) {
      // Check what Chrome presented, not only the time it accepted.
      await page.evaluate(()=>{
        const video=document.querySelector("video");
        function watch(_,info) {
          window.displayed=Math.round(info.mediaTime*24);
          video.requestVideoFrameCallback(watch);
        }
        video.requestVideoFrameCallback(watch);
      });
      for(let f=1;f<=7;f++) {
        await page.keyboard.press("ArrowRight");
        await page.waitForFunction(i=>window.displayed===i,f);
      }
    }
    if(width<500) {
      for(const [frame,source] of [[42,56],[107,184]]) {
        const box=await page.locator("#seek").boundingBox();
        await page.locator("#seek").tap({position:{x:(frame+.5)*box.width/162,y:12}});
        await verifyFrame(frame,source);
      }
      await clips.last().tap();
    }
    else await clips.last().click();
    await verifyFrame(107,184);
    await page.click("#lang");
    await ready();
    await verifyFrame(107,184);
    await page.click("#next");
    await verifyFrame(108,185);
    await page.click("#split");
    assert.equal(await clips.count(),5);
    if (width===1360) {
      let warned=false;
      page.once("dialog",async dialog=>{warned=dialog.type()==="confirm";await dialog.dismiss();});
      await page.click("#demo");
      assert.ok(warned);
      assert.equal(await clips.count(),5);
    }
    await page.click("#adjust");
    await page.fill("#sourceIn","0");
    await page.click("#apply");
    await verifyFrame(108,0);
    await page.click("#adjust");
    await page.click("#clear");
    assert.equal(await page.isVisible("#blank"),true);
    assert.match(await page.innerText("#status"),/00:02\.25/);
    assert.equal(await page.isVisible("#gap"),false);
    await page.click("#longest");
    assert.equal(await page.inputValue("#seek"),"108");
    // A manual split must survive export, even inside one continuous gap.
    await page.click("#next");
    await page.click("#split");
    assert.equal(await page.isVisible("#gap"),false);
    if(width===1360) {
      const edited=unzipSync(await download("SpliceBack-audio-example.zip"));
      assert.match(Buffer.from(edited["short.mlt"]).toString(),/<blank length="1"\/>\s*<blank length="53"\/>/);
    }
    await clips.nth(1).click();
    await page.click("#adjust");
    await page.click("#clear");
    assert.match(await page.innerText("#status"),/00:03\.75/);
    assert.match(await page.innerText("#longest"),/00:02\.25/);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    await page.click("#longest");
    assert.equal(await page.inputValue("#seek"),"108");
    await page.click("#gap");
    assert.equal(await page.inputValue("#seek"),"42");
    await page.click("#undo");
    await page.click("#undo");
    await page.click("#longest");
    for(let i=0;i<3;i++) await page.click("#undo");
    assert.equal(await clips.count(),4);
    assert.equal(await page.isVisible("#longest"),false);
    await verifyFrame(108,185);
    if(width===1360) {
      const archive=await download("SpliceBack-audio-example.zip");
      const zip=unzipSync(archive);
      assert.equal(Buffer.from(zip["LICENSE.txt"]).toString(),await readFile(file("LICENSE"),"utf8"));
      for(const name of ["reference.mp4","last-light.mp3"]) {
        assert.ok(Buffer.from(zip[name]).equals(await readFile(file("demo/"+name))));
      }
      const xml=Buffer.from(zip["short.mlt"]).toString();
      for(const [start,end] of [[0,41],[56,91],[112,140],[184,238]]) {
        assert.ok(xml.includes('<entry producer="chain0" in="'+start+'" out="'+end+'"/>'));
      }
      await clips.nth(1).click();
      await page.keyboard.press("ArrowRight");
      await verifyFrame(43,57);
      await page.keyboard.press("Space");
      await page.waitForFunction(()=>{
        const a=document.querySelector("audio"),v=document.querySelector("video");
        return a.currentTime>2 && !a.paused && !v.seeking && Math.abs(v.currentTime-a.currentTime-14/24)<.13;
      });
      await page.click("#play");
      await page.click("#open");
      await page.setInputFiles("#cameraFile",file("demo/reference.mp4"));
      await page.setInputFiles("#mixFile",file("demo/last-light.mp3"));
      await page.click("#pick .primary");
      await ready();
      assert.equal((await download("short.mlt")).toString(),xml);
      // A failed import must preserve the current project.
      await page.click("#open");
      await page.setInputFiles("#mixFile",{name:"broken.mp3",mimeType:"audio/mpeg",buffer:Buffer.from("bad")});
      await page.click("#pick .primary");
      await page.waitForSelector("#alert:visible");
      assert.equal((await download("short.mlt")).toString(),xml);
      if(pack) {
        // Feed Shotcut the same archive a visitor downloads.
        await mkdir(file(".cache"),{recursive:true});
        await writeFile(file(".cache/SpliceBack-audio-example.zip"),archive);
      }
    }
    await page.close();
    console.log(width+" px: offline media, language, source trim, blank, split and undo passed");
  }
  assert.deepEqual(issues,[]);
} finally {await browser.close();}
