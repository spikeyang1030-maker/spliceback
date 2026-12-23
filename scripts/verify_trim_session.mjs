// Save actual review and trim decisions, close the page, and reopen from disk.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const browser = await chromium.launch({channel:"chrome"});
const issues = [];
const base = process.argv[2] || "dist";
async function open(name) {
  const p = await browser.newPage({offline:true,locale:"en-US",viewport:{width:1366,height:768}});
  p.on("pageerror",e => issues.push(e.message));
  p.on("request",r => {if (!/^(file|data|blob):/.test(r.url())) issues.push(r.url());});
  await p.goto(pathToFileURL(resolve(base,name+".html")).href);
  await p.waitForSelector(name === "SpliceBack" ? "#workspace" : "#desk");
  return p;
}
async function save(p) {
  await p.click("#saveSession");
  const [file] = await Promise.all([p.waitForEvent("download"),p.click("#saveProgress")]);
  const json = await readFile(await file.path());
  assert.ok(await p.isHidden("#changed"));
  return json;
}
const input = buffer => ({name:"session.json",mimeType:"application/json",buffer});
async function resumeCut(p, data) {
  await p.click("#open");
  await p.setInputFiles("#session",input(data));
  await p.click("#pick .primary");
  await p.waitForSelector("#busy",{state:"hidden"});
  assert.ok(await p.isHidden("#problem"),await p.textContent("#error"));
}
async function resumeReview(p,data) {
  await p.click("#open");
  await p.click("#resume");
  await p.setInputFiles("#sessionFile",input(data));
  await p.click("#reopenSample");
  await p.waitForSelector("#projectFile",{state:"hidden"});
  await p.waitForSelector("#workspace");
  assert.equal(await p.locator("body").getAttribute("data-state"),"ready");
}
async function checkSelection(p,start,end) {
  assert.equal(await p.inputValue("#in"),String(start));
  assert.equal(await p.inputValue("#out"),String(end));
}

try {
  const cut = await open("SpliceBack-Cut");
  await cut.locator(".tile").first().click();
  await cut.click("#inMinus");
  await cut.locator(".tile").last().click();
  await cut.click("#bring");
  await cut.click("#outMinus");
  await checkSelection(cut,14,117);
  const saved = await save(cut);
  const record = JSON.parse(saved);
  assert.equal(record.version,2);
  assert.equal(record.frame,184);
  assert.equal(record.edit.reference.frameCount,240);
  assert.deepEqual(record.trims[0],{before:1,after:0});
  assert.deepEqual(record.trims.at(-1),{before:48,after:-1});
  await cut.close();

  const full = await open("SpliceBack");
  await resumeReview(full,saved);
  assert.equal(await full.inputValue("#playhead"),"184");
  await full.click("#goCut");
  await checkSelection(full,14,117);
  assert.equal(await full.locator(".tile b:visible").count(),2);
  assert.ok(await full.isHidden("#changed"));
  await full.click("#goEdit");
  await full.click("#next");
  await full.click("#split");
  // Reject the trim reset. Undoing the split must still bring back both trims.
  let asked = false;
  full.once("dialog",async d => {asked = true; await d.dismiss();});
  await full.click("#goCut");
  assert.ok(asked);
  assert.ok(await full.isVisible("#workspace"));
  await full.click("#undo");
  await full.click("#goCut");
  await checkSelection(full,14,117);
  await full.click("#goEdit");
  await full.click("#split");
  full.once("dialog",async d => {await d.accept();});
  await full.click("#goCut");
  await full.waitForSelector("#desk");
  assert.equal(await full.locator(".tile").count(),6);
  assert.equal(await full.locator(".tile b:visible").count(),1);
  assert.ok(await full.isVisible("#changed"));
  const revised = await save(full);
  assert.deepEqual(JSON.parse(revised).trims[0],{before:1,after:0});
  assert.equal(JSON.parse(revised).frame,185);
  await full.close();

  const back = await open("SpliceBack-Cut");
  await resumeCut(back,revised);
  assert.equal(await back.locator(".tile").count(),6);
  await checkSelection(back,63,118);
  await back.locator(".tile").first().click();
  await checkSelection(back,23,66);
  await back.click("#reset");
  assert.ok(await back.isVisible("#changed"));
  const clean = JSON.parse(await save(back));
  assert.equal(clean.version,1);
  assert.ok(!("trims" in clean));
  const legacy = await readFile("tests/fixtures/sample-v020.spliceback.json");
  await resumeCut(back,legacy);
  await back.click("#goEdit");
  await back.waitForSelector("#workspace");
  assert.deepEqual(JSON.parse(await save(back)),JSON.parse(legacy));
  await back.close();
  console.log("Cold reopen, split conflicts, retained trims and legacy sample verified offline.");

  if (process.argv.includes("--field")) {
    const camera = await open("SpliceBack-Camera");
    await camera.click("#bring");
    const real = await save(camera);
    await camera.close();
    const p = await open("SpliceBack-Camera");
    await resumeCut(p,real);
    await checkSelection(p,44,159);
    await p.click("#goEdit");
    assert.equal(await p.textContent("#title"),"Street crossing");
    await resumeReview(p,real);
    await p.click("#goCut");
    await checkSelection(p,44,159);
    await p.close();
    console.log("Reopened camera trims with both sample loaders.");
  }
  assert.deepEqual(issues,[]);
} finally { await browser.close(); }
