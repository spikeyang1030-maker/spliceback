// Optional field measurements. File names and cut lists never enter the worker as hints.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const url = pathToFileURL(resolve("dist/SpliceBack-Local.html")).href;
const b = await chromium.launch({channel:process.env.TEST_BROWSER || "chrome"});
const faults = [];
try {
  const p=await b.newPage({offline:true,locale:"en-US"});
  p.on("pageerror",e=>faults.push(e.message));
  p.on("request",r=>{ if (/^https?:/i.test(r.url())) faults.push(r.url()); });
  p.setDefaultTimeout(180000);
  await p.goto(url);
  async function check(file,expected) {
    await p.setInputFiles("#singleFile",file);
    await p.waitForSelector("#sceneWork:visible, #sceneBusy:visible #sceneProgress[hidden]",{state:"attached"});
    assert.equal(await p.isVisible("#sceneWork"),true,await p.textContent("#sceneStage"));
    const result=await p.locator("#sceneList option:not(:disabled)").evaluateAll(os=>os.map(o=>+o.value));
    const missed=expected.filter(n=>!result.includes(n));
    const extra=result.filter(n=>!expected.includes(n));
    const review=[];
    while(await p.isVisible("#sceneSuggest") && review.length<1000) {
      await p.click("#sceneSuggest");
      const frame=Number(await p.inputValue("#sceneFrame"));
      if (review.includes(frame)) break;
      review.push(frame);
    }
    console.log(JSON.stringify({file:file.split(/[\\/]/).pop(),expected:expected.length,found:expected.length-missed.length,extra,missed,review}));
    await p.click("#sceneClose");
  }
  const special=".cache/split-checks";
  const cases=JSON.parse(await readFile(resolve(special,"expected.json")));
  for (const [name,expected] of Object.entries(cases)) await check(resolve(special,name),expected);
  for (const root of process.argv.slice(2)) {
    const manifest=JSON.parse(await readFile(resolve(root,"manifest.json")));
    console.log("Seed",manifest.seed);
    const plan=manifest.edits["edit-01"];
    const expected=plan.cuts.slice(1).map(c=>c.start);
    for (const name of ["edit-01-normal.mp4","edit-01-proxy.mp4"]) await check(resolve(root,name),expected);
    for (const name of plan.sources) await check(resolve(root,name),[]);
  }
  assert.deepEqual(faults,[]);
} finally {await b.close()}
