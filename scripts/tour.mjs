// Optional visual regression tour of the packaged demo. Requires FFmpeg on PATH or FFMPEG.
import { chromium } from "playwright-core";
import { spawnSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const dir = resolve(".cache/tour");
await mkdir(dir, {recursive:true});
const browser = await chromium.launch({channel:"chrome",headless:true,args:["--mute-audio"]});
let index = 0;
try {
  const ctx = await browser.newContext({viewport:{width:1200,height:812},locale:"en-US",offline:true});
  const page = await ctx.newPage();
  await page.goto(new URL("../dist/SpliceBack-Sound.html",import.meta.url).href);
  await page.waitForSelector("#renderSound");
  await page.click("#goEdit");
  await page.locator('body[data-state="ready"]').waitFor();
  const shots = page.locator("#strip button");
  assert.equal(await shots.count(),5);

  async function capture(repeat=1, ids=["ref","source"]) {
    await page.waitForFunction(ids=>ids.every(id=>{
      const v=document.getElementById(id);
      return v.readyState>=2 && !v.seeking;
    }),ids);
    const pixels = await page.screenshot();
    for (let i=0; i<repeat; i++) await writeFile(resolve(dir,String(index++)+".png"),pixels);
  }

  await shots.first().click();
  await capture(5);
  await page.screenshot({path:"docs/timeline.png"});
  for (const i of [1,2,3,4]) {
    await shots.nth(i).click();
    await capture(2);
  }
  await page.locator("#handle").click();
  assert.equal(await page.inputValue("#scan"),"14");
  assert.equal(await page.inputValue("#playhead"),"184");
  await capture(6);
  await page.screenshot({path:"docs/before-cut.png"});
  await page.hover("#goCut");
  await capture(2);
  await page.click("#goCut");
  await page.waitForSelector("#desk");
  assert.equal(await page.inputValue("#in"),"62");
  const picture = n => capture(n,["picture"]);
  await page.evaluate(() => window.scrollTo(0,0));
  await page.click("#hearTake");
  await page.hover("#bring");
  await picture(6);
  await page.click("#bring");
  await page.waitForFunction(()=>!document.querySelector("#picture").paused);
  await page.click("#play");
  assert.equal(await page.inputValue("#in"),"14");
  assert.equal(await page.textContent("#duration"),"10.00 s → 12.00 s");
  // Step the actual source preview through the 48 restored frames.
  await page.mouse.move(5,5);
  for (let n=0; n<=48; n+=4) {
    await page.locator("#scrub").evaluate((el,n)=>{
      el.value=String(n);
      el.dispatchEvent(new Event("input"));
    },n);
    await page.evaluate(() => window.scrollTo(0,0));
    await picture(n===0 ? 4 : 1);
    if (n === 8) await page.screenshot({path:"docs/cut.png"});
  }
  await page.hover("#renderSound");
  await picture(5);
  await page.click("#renderSound");
  await page.waitForSelector("#download");
  await page.locator("#result").evaluate(v => { v.currentTime = 8; return v.play(); });
  await page.waitForFunction(() => document.querySelector("#result").currentTime >= 8.35);
  await page.locator("#result").evaluate(v => v.pause());
  await page.hover("#download");
  await page.locator("#delivery").evaluate(el => el.scrollIntoView({block:"center"}));
  await page.waitForFunction(() => document.querySelector("#result").readyState >= 3);
  await page.waitForTimeout(1200); // Let native seeking controls settle before capturing the still.
  await capture(9,["result"]);
  assert.match(await page.textContent("#movie"),/12.00 s.*Take audio/);
  await ctx.close();
} finally {
  await browser.close();
}
const processResult = spawnSync(process.env.FFMPEG || "ffmpeg", [
  "-v","error","-y","-framerate","6","-i",resolve(dir,"%d.png"),"-frames:v",String(index),
  "-filter_complex","[0:v]scale=960:-2:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle",
  "-loop","0","docs/tour.gif",
],{stdio:"inherit"});
if (processResult.error) throw processResult.error;
assert.equal(processResult.status,0);
