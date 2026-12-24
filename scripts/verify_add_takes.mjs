// node scripts/verify_add_takes.mjs [path/to/SpliceBack-Wide.html]
import { chromium } from "playwright-core";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const editor = pathToFileURL(resolve(process.argv[2] ?? "dist/SpliceBack-Wide.html"));
const output = resolve(".cache/add-takes");
await mkdir(output,{recursive:true});
const browser = await chromium.launch({channel:"chrome"});
try {
  const page = await browser.newPage({offline:true,locale:"en-US",acceptDownloads:true});
  const issues = [];
  page.on("pageerror", e=>issues.push(e.message));
  page.on("request", r=>{ if (/^https?:/i.test(r.url())) issues.push(r.url()); });
  async function download(selector) {
    const [file] = await Promise.all([page.waitForEvent("download"),page.click(selector)]);
    return readFile(await file.path());
  }
  async function save() {
    await page.click("#saveSession");
    return JSON.parse(await download("#saveProgress"));
  }
  async function reopen(project) {
    await page.reload();
    await page.waitForSelector("#workspace");
    await page.click("#open");
    await page.click("#resume");
    await page.setInputFiles("#sessionFile",{name:"project.spliceback.json",mimeType:"application/json",
      buffer:Buffer.from(JSON.stringify(project))});
    await page.click("#reopenSample");
    await page.waitForSelector("#projectFile",{state:"hidden"});
    await page.waitForSelector("#workspace");
    assert.deepEqual(await save(),project);
  }
  const checks = page.locator("#fillList li input");
  async function proposals(n) {
    await page.click("#addTakes");
    await checks.first().waitFor();
    assert.ok(await page.isHidden("#extraTakes"));
    assert.equal(await checks.count(),n);
    assert.ok(await page.isDisabled("#fillApply"));
    assert.ok(await page.locator("#fillDialog").evaluate(d=>d.scrollWidth<=d.clientWidth));
  }
  async function pair(a,b) {
    await page.waitForFunction(([a,b])=>[a,b].every((n,i)=>{
      const v = document.getElementById(i?"fillWide":"fillPortrait");
      return !v.seeking && v.readyState>=2 && Math.floor(v.currentTime*24)===n;
    }),[a,b]);
  }
  await page.goto(editor.href);
  await page.waitForSelector("#workspace");
  assert.ok(await page.isHidden("#addTakes"));
  await page.click("#omitTake");
  await page.waitForSelector("#rough:enabled");
  const base = await save();
  // Close in the same task that starts the worker. No partial update may escape.
  await page.evaluate(()=>{
    document.getElementById("addTakes").click();
    document.getElementById("fillClose").click();
  });
  assert.deepEqual(await save(),base);
  assert.ok(await page.isDisabled("#undo"));

  // A reopened partial session can already have trims on another take.
  const trims = base.edit.segments.map((_,i)=>({before:i===0?2:0,after:0}));
  await reopen({...base,trims});
  await page.locator("#shots button").nth(2).click();
  await page.selectOption("#choice",{label:"Use the finished export"});
  await page.click("#apply");
  await page.locator("#playhead").evaluate(slider=>{
    slider.value="70";
    slider.dispatchEvent(new Event("input"));
  });
  await page.click("#split");
  const split = await save();
  assert.equal(split.edit.segments[3].status,"kept");
  await page.setViewportSize({width:320,height:700});
  await page.click("#lang");
  await proposals(2);
  await checks.nth(1).check();
  await pair(70,67);
  await page.focus("#fillProbe");
  await page.keyboard.press("End");
  await pair(117,114);
  assert.equal(await page.textContent("#fillCount"),"已选 48 帧");
  await page.click("#fillApply");
  const selective = await save();
  assert.equal(selective.frame,70);
  assert.deepEqual(selective.trims,split.trims);
  assert.deepEqual(selective.edit.segments.map(s=>s.status),["matched","missing","matched","kept","matched"]);
  assert.equal(selective.edit.segments[2].match.sourceStart,67);
  for (const i of [0,1,3,4]) assert.deepEqual(selective.edit.segments[i],split.edit.segments[i]);
  await page.click("#undo");
  assert.deepEqual(await save(),split);
  await page.setViewportSize({width:1280,height:800});

  await reopen(base);
  await proposals(1);
  await pair(55,52);
  await checks.first().check();
  await page.click("#fillApply");
  assert.ok(await page.isHidden("#rough") && await page.isEnabled("#goCut"));
  const complete = await save();
  assert.deepEqual(complete.edit.sources.map(s=>s.name),["skyline.mp4","station.mp4","geese.mp4"]);
  assert.equal(complete.edit.segments[1].match.sourceId,complete.edit.sources[2].id);
  assert.equal(complete.edit.segments[1].match.cropX,317);
  await page.click("#goCut");
  await page.click("#render");
  await page.waitForSelector("#download",{timeout:120000});
  await writeFile(resolve(output,"restored.mp4"),await download("#download"));
  await page.click("#inMinus");
  await page.click("#goEdit");
  await page.click("#undo");
  const back = await save();
  assert.deepEqual(back.edit,base.edit);
  assert.deepEqual(back.fingerprints,base.fingerprints);
  assert.equal(back.trims[0].before,1);
  await proposals(1);
  await checks.first().check();
  await page.click("#fillApply");
  const relinked = await save();
  assert.deepEqual(relinked.trims,back.trims);
  await reopen(relinked);
  await page.click("#goCut");
  await page.waitForSelector("#desk");
  assert.ok(await page.isHidden("#download"));
  // The share link starts directly on the missing shot with nothing selected.
  await page.goto(editor.href+"?find=geese#zh");
  await checks.first().waitFor();
  await pair(55,52);
  assert.ok(await page.isDisabled("#fillApply"));
  assert.equal(await page.textContent("#fillTitle"),"补入缺失原片");
  await checks.first().check();
  await page.click("#fillApply");
  assert.equal(await page.inputValue("#playhead"),"55");
  assert.equal(await page.textContent("#sourceName"),"geese.mp4");
  assert.equal(await page.textContent("#result"),"✓ 已链接 4 / 4");
  await page.click("#undo");
  assert.equal(await page.textContent("#result"),"1 段待确认");
  assert.deepEqual(issues,[]);
  console.log("Verified cancellation, split, kept shot, 320px scrub, selective link, MP4, undo across panes, trims and v3 reopen.");
} finally { await browser.close(); }
