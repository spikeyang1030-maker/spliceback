// Run after scripts/field/jump_demo.py. No server, network or answer file.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const folder = resolve(".cache/jump-demo");
await mkdir(folder, { recursive:true });
const file = pathToFileURL(resolve(process.argv[2] ?? "dist/jumps/index.html"));
const browser = await chromium.launch({ channel:"chrome" });
try {
  for (const [width,height,lang] of [[1280,880,"zh"],[390,850,"en"],[320,760,"zh"]]) {
    const page = await browser.newPage({ viewport:{width,height}, offline:true, locale:"en-US" });
    page.setDefaultTimeout(30000);
    const errors = [];
    page.on("pageerror",e => errors.push(e.message));
    page.on("console",msg => { if(msg.type()==="error") errors.push(msg.text()); });
    const requests = [];
    page.on("request",r => { if (/^https?:/.test(r.url())) requests.push(r.url()); });
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    await page.goto(file.href + "#" + lang);
    const shot = stage => page.screenshot({path:resolve(folder,width+"-"+stage+".png"),fullPage:true});
    await page.waitForFunction(() => document.querySelector("video").readyState>=2);
    await shot("intro");
    assert.ok(await fits());
    assert.equal(await page.isVisible("#answer"), false);
    await page.click("#play");
    await page.waitForFunction(()=>Number(document.querySelector("#pos").value)>=3);
    await page.click("#run");
    await page.waitForFunction(()=>!document.querySelector("#run").disabled);
    await shot("score");
    assert.deepEqual(errors,[]);
    assert.ok(await page.isVisible("#answer"), await page.textContent("#status"));
    assert.ok(await fits());
    assert.equal(await page.inputValue("#pos"),"48");
    await page.click("#skip");
    assert.equal(await page.inputValue("#pos"),"103");
    assert.match(await page.textContent("#placement"),/231$/);
    await page.click("#back");
    assert.match(await page.textContent("#placement"),/229$/);
    assert.equal(await page.inputValue("#pos"),"102");
    await page.click("#next");
    assert.equal(await page.inputValue("#pos"),"103");
    await page.click("#hold");
    assert.equal(await page.inputValue("#pos"),"48");
    await page.waitForFunction(()=>!document.querySelector("video").seeking);
    assert.ok(await page.evaluate(()=>Math.floor(document.querySelector("video").currentTime*24)===48));
    assert.match(await page.textContent("#placement"),/175$/);
    await page.click("#back");
    assert.match(await page.textContent("#placement"),/175$/);
    await page.click("#language");
    assert.ok(await fits());
    assert.deepEqual(await page.locator(".score strong").allTextContents(),["0 / 160","160 / 160"]);
    const download = async id => {
      const [item] = await Promise.all([page.waitForEvent("download"),page.click("#"+id)]);
      return readFile(await item.path());
    };
    const {plan,release,c953559} = JSON.parse(await download("json"));
    assert.equal(release.pending,160);
    assert.equal(release.wrong,0);
    assert.equal(c953559.correct,160);
    assert.deepEqual(plan.map(c=>[c.start,c.end,c.sourceStart]),[[0,48,128],[48,103,175],[103,160,231]]);
    assert.deepEqual(c953559.edit.segments.map(c=>[c.start,c.end,c.match.sourceStart]),
      [[0,48,128],[48,103,175],[103,160,231]]);
    for(const [id,name] of [["movie","finished.mp4"],["source","station.mp4"]]){
      const media = await download(id);
      assert.equal(media.length,await page.evaluate(i=>files[i].size,id==="movie"?0:1));
      assert.ok(media.includes(Buffer.from("ftyp")));
      if (width===1280) await writeFile(resolve(folder,name),media);
    }
    if(width===1280){
      await page.click("#run");
      await page.waitForFunction(()=>!document.querySelector("#run").disabled);
      const rerun=JSON.parse(await download("json"));
      assert.deepEqual(rerun,{plan,release,c953559});
    }
    assert.deepEqual(requests,[]);
    assert.deepEqual(errors,[]);
    console.log(width, "offline playback, comparison, exact links, both languages and downloads verified");
    await page.close();
  }
} finally {
  await browser.close();
}
