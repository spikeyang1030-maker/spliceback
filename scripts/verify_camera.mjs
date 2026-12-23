/** Run after building the optional live-action example. */
import assert from "node:assert/strict";
import { mkdir,readFile,writeFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import { unzipSync } from "fflate";

const root=new URL("../",import.meta.url);
const file=path=>new URL(path,root);
const browser=await chromium.launch({channel:"chrome"});
try {
  const page=await browser.newPage({viewport:{width:1366,height:768},locale:"en-US",offline:true});
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(!/^(file|blob|data):/.test(r.url()))errors.push(r.url());});
  await page.goto(process.argv[2] || file("dist/SpliceBack-Camera.html").href);
  await page.waitForSelector("#desk");
  const tiles=page.locator(".tile");
  assert.equal(await tiles.count(),4);
  assert.equal(await page.inputValue("#in"),"92");
  for(const [i,[name,start,end]] of [
    ["skyline",8,57],["takeoff",94,152],["geese",92,159],["skyline",114,180],
  ].entries()) {
    await tiles.nth(i).click();
    assert.equal(await page.getAttribute("#source","title"),name+".mp4");
    assert.equal(await page.inputValue("#in"),String(start));
    assert.equal(await page.inputValue("#out"),String(end));
  }
  await tiles.nth(2).click();
  await page.click("#bring");
  assert.equal(await page.inputValue("#in"),"44");
  await page.click("#project");
  const [zip]=await Promise.all([page.waitForEvent("download"),page.click("#save")]);
  const data=await readFile(await zip.path());
  const items=unzipSync(data);
  assert.ok(Buffer.from(items["LICENSE.txt"]).equals(await readFile(file("docs/camera-credits.txt"))));
  assert.ok(Buffer.from(items["recut.mlt"]).toString().includes('width="1280" height="720"'));
  assert.ok(Buffer.from(items["recut.csv"]).toString().includes('107,222,matched,"geese.mp4",44,159,'));
  for(const name of ["skyline.mp4","takeoff.mp4","geese.mp4"])
    assert.ok(Buffer.from(items[name]).equals(await readFile(file(".cache/cut-real/"+name))));
  await mkdir(file(".cache/movie/"),{recursive:true});
  await writeFile(file(".cache/movie/camera.zip"),data);
  await page.click("#render");
  await page.waitForSelector("#delivery:visible");
  const [mp4]=await Promise.all([page.waitForEvent("download"),page.click("#download")]);
  await writeFile(file(".cache/movie/camera.mp4"),await readFile(await mp4.path()));
  console.log(await page.innerText("#movie"));
  assert.deepEqual(errors,[]);
} finally {await browser.close();}
