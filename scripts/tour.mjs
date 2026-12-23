// Optional visual regression tour of the packaged demo. Requires FFmpeg on PATH or FFMPEG.
import { chromium } from "playwright-core";
import { spawnSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const dir = resolve(".cache/tour");
await mkdir(dir, {recursive:true});
const browser = await chromium.launch({channel:"chrome",headless:true});
let index = 0;
try {
  const ctx = await browser.newContext({viewport:{width:1200,height:812},locale:"en-US",offline:true});
  const page = await ctx.newPage();
  await page.goto(new URL("../dist/SpliceBack.html",import.meta.url).href);
  await page.locator('body[data-state="ready"]').waitFor();
  const shots = page.locator("#strip button");
  assert.equal(await shots.count(),5);

  async function capture(repeat=1) {
    await page.waitForFunction(()=>["ref","source"].every(id=>{
      const v=document.getElementById(id);
      return v.readyState>=2 && !v.seeking;
    }));
    const pixels = await page.screenshot();
    for (let i=0; i<repeat; i++) await writeFile(resolve(dir,String(index++)+".png"),pixels);
  }

  await capture(5);
  for (const i of [1,2,3,4]) {
    await shots.nth(i).click();
    await capture(3);
  }
  await page.locator("#handle").hover();
  await capture(2);
  await page.locator("#handle").click();
  assert.equal(await page.locator("#scan").inputValue(),"14");
  await capture(5);
  // Inspect several frames while the finished video stays parked on the cut.
  for (let j=0; j<8; j++) {
    for (let step=0;step<6;step++) await page.locator("#scan").press("ArrowRight");
    assert.equal(await page.locator("#playhead").inputValue(),"184");
    await capture();
  }
  await page.locator("#resetShot").click();
  await capture(5);
  await ctx.close();
} finally {
  await browser.close();
}
const processResult = spawnSync(process.env.FFMPEG || "ffmpeg", [
  "-v","error","-y","-framerate","4","-i",resolve(dir,"%d.png"),"-frames:v",String(index),
  "-filter_complex","[0:v]scale=960:-2:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle",
  "-loop","0","docs/tour.gif",
],{stdio:"inherit"});
if (processResult.error) throw processResult.error;
assert.equal(processResult.status,0);
