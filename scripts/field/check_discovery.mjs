// node scripts/field/check_discovery.mjs .cache/long-confirm [other long_edit.py directories]
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

assert.ok(process.argv[2],"Pass at least one directory from long_edit.py");
const url = pathToFileURL(resolve("dist/SpliceBack-Local.html")).href;
const browser = await chromium.launch({channel:process.env.TEST_BROWSER || "chrome"});
const issues = [];
const label = i=>"clip-"+(180-i*7)+".mp4";

function measure(edit,truth,names) {
  const origins = new Map(edit.sources.map(s=>[s.id,s.name]));
  const expected = truth.flatMap(cut=>Array.from({length:cut.end-cut.start},(_,i)=>
    [names.get(cut.source),cut.sourceStart+i]));
  assert.equal(edit.reference.frameCount,expected.length);
  const score = {correct:0,wrong:0,unlinked:0};
  for (const {start,end,match} of edit.segments) {
    for (let i=start;i<end;i++) {
      const [file,frame]=expected[i];
      if (!match) score.unlinked++;
      else if (origins.get(match.sourceId)===file && match.sourceStart+i-start===frame) score.correct++;
      else score.wrong++;
    }
  }
  assert.equal(score.correct+score.wrong+score.unlinked,expected.length);
  return score;
}

async function trial(root,seed,plan,mode,paths,expected) {
  const page=await browser.newPage({offline:true,acceptDownloads:true,locale:"en-US"});
  page.setDefaultTimeout(180000);
  page.on("pageerror",e=>issues.push(e.message));
  page.on("request",r=>{if (/^https?:/i.test(r.url())) issues.push(r.url());});
  try {
    await page.goto(url+"#en");
    // Neutral filenames, no directory hints or original last-modified times.
    // Keep the cut list and answer key outside the browser.
    await page.evaluate(()=>{
      document.querySelector("#setFiles").addEventListener("change",e=>{
        const transfer = new DataTransfer();
        [...e.target.files].forEach((f,i)=>transfer.items.add(new File([f],"clip-"+(180-i*7)+".mp4",
          {type:"video/mp4",lastModified:1000})));
        e.target.files = transfer.files;
      },{once:true,capture:true});
    });
    await page.setInputFiles("#setFiles",paths.map(f=>resolve(root,f)));
    await page.waitForSelector("#chooseEdit[open] #setProgress[hidden]",{state:"attached"});
    assert.equal(await page.locator("#setList input").count(),paths.length);
    const picked = await page.locator("#setList input").evaluateAll(radios=>radios.findIndex(r=>r.checked));
    const result = {seed,mode,expected,picked};
    if (picked===-1) {
      assert.match(await page.textContent("#setTip"),/No single edit/);
      assert.ok(await page.isDisabled("#useSet"));
    } else if (picked===expected) {
      // Check downstream matching separately from choosing the right video.
      await page.click("#useSet");
      await page.waitForSelector('#workspace:visible,#notice:visible');
      assert.ok(await page.isVisible("#workspace"),await page.textContent("#error"));
      await page.click("#saveSession");
      const [review]=await Promise.all([page.waitForEvent("download"),page.click("#saveProgress")]);
      const {edit}=JSON.parse(await readFile(await review.path()));
      assert.equal(edit.reference.name,label(expected));
      result.frames=measure(edit,plan.cuts,new Map(paths.map((file,i)=>[file,label(i)])));
    }
    console.log(JSON.stringify(result));
    if (picked>=0 && picked!==expected) issues.push(result);
  } finally { await page.close(); }
}

try {
  for (const root of process.argv.slice(2)) {
    const {seed,edits}=JSON.parse(await readFile(resolve(root,"manifest.json")));
    const plan=edits["edit-01"], raw=plan.sources;
    const hd="edit-01-normal.mp4", proxy="edit-01-proxy.mp4";
    await trial(root,seed,plan,"720p",raw.toSpliced(2,0,hd),2);
    await trial(root,seed,plan,"360p",raw.toReversed().toSpliced(7,0,proxy),7);
    await trial(root,seed,plan,"two versions",raw.toSpliced(1,0,proxy).toSpliced(9,0,hd),-1);
    await trial(root,seed,plan,"only originals",raw,-1);
  }
  assert.deepEqual(issues,[]);
} finally { await browser.close(); }
