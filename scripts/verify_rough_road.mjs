// Called by scripts/field/check_portrait.py. Omit mesa.mp4, used twice in the edit.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

const dir = process.argv[2];
const browser = await chromium.launch({channel:"chrome"});
try {
  const page = await browser.newPage({offline:true, locale:"en-US", acceptDownloads:true});
  const issues = [];
  page.on("pageerror", e => issues.push(e.message));
  page.on("request", r => { if (/^https?:/i.test(r.url())) issues.push(r.url()); });
  async function save(button, name) {
    const [file] = await Promise.all([page.waitForEvent("download"), page.click(button)]);
    if (!name) return readFile(await file.path(), "utf8");
    await file.saveAs(resolve(dir, name));
  }
  await page.goto(new URL("../dist/SpliceBack.html", import.meta.url).href);
  await page.waitForSelector('body[data-state="ready"]');
  await page.click("#open");
  await page.setInputFiles("#refFile", resolve(dir, "offset.mp4"));
  await page.setInputFiles("#srcFiles", ["moonrise.mp4","alpine.mp4"].map(s => resolve("demo", s)));
  await page.check("#portrait");
  await page.click("#start");
  await page.waitForSelector('body:is([data-state="ready"],[data-state="error"])');
  assert.equal(await page.getAttribute("body","data-state"), "ready", await page.textContent("#error"));
  assert.ok(await page.isDisabled("#goCut"));
  await page.click("#rough");
  assert.deepEqual(await page.locator("#roughShots b").allTextContents(), ["#01","#03"]);
  assert.equal(await page.textContent("#wideTotal"), "Wide 150 frames");
  assert.equal(await page.textContent("#verticalTotal"), "Portrait 90 frames");
  await save("#roughProject", "rough.zip");
  await page.click("#roughStart");
  await page.waitForSelector("#roughSave:visible, #roughStart:visible", {timeout:60000});
  assert.ok(await page.isVisible("#roughSave"), await page.textContent("#roughStatus"));
  await save("#roughSave", "rough.mp4");
  await page.click("#roughCut .close");

  // Adding a take must not silently replace a file already used by the edit.
  await page.click("#addTakes");
  await page.setInputFiles("#extraTakes", {
    name:"ALPINE.MP4", mimeType:"video/mp4", buffer:await readFile("demo/alpine.mp4"),
  });
  await page.locator("#fillError").filter({hasText:/\S/}).waitFor();
  assert.ok(await page.isDisabled("#fillApply"));
  // A failed decode or a search with no offers must leave the old edit open.
  await page.setInputFiles("#extraTakes", {name:"broken.mp4",mimeType:"video/mp4",buffer:Buffer.from("bad")});
  await page.locator("#fillError").filter({hasText:/broken.mp4/}).waitFor();
  await page.click("#fillRescan");
  await page.waitForSelector("#fillAgain:visible, #fillError:visible");
  assert.match(await page.textContent("#fillNote"),/No clear match/);
  assert.ok(await page.isDisabled("#fillApply"));
  await page.click("#fillAgain");
  await page.click("#fillClose");
  assert.ok(await page.isDisabled("#undo"));

  const plan = JSON.parse(await readFile(resolve(dir, "manifest.json"), "utf8"));
  async function session(missing) {
    await page.click("#saveSession");
    const {version, edit, fingerprints} = JSON.parse(await save("#saveProgress"));
    assert.equal(version, 3);
    assert.equal(edit.portrait, true);
    assert.deepEqual([edit.reference.name,edit.reference.frameCount], ["offset.mp4",240]);
    const names = new Map(edit.sources.map(s => [s.id, s.name]));
    const used = new Set(plan.cuts.filter((_,i) => !missing.includes(i)).map(c => c.source));
    assert.deepEqual([...names.values()], plan.sources.filter(s => used.has(s)));
    assert.equal(fingerprints.length, names.size + 1);
    assert.equal(edit.segments.length, plan.cuts.length);
    for (const [i, {start,end,status,match}] of edit.segments.entries()) {
      const cut = plan.cuts[i];
      assert.deepEqual([start,end], [cut.start,cut.end]);
      if (missing.includes(i)) {
        assert.equal(status, "missing");
        assert.equal(match, null);
      } else {
        assert.equal(status, "matched");
        assert.deepEqual([names.get(match.sourceId), match.sourceStart], [cut.source, cut.sourceStart]);
        assert.ok(Math.abs(match.cropX - plan.profiles.offset.xByCut[i]) <= 2);
      }
    }
    return edit;
  }
  const choices = page.locator('#fillList li input[type="checkbox"]');
  async function scan(reuse = false) {
    await page.click("#addTakes");
    if (reuse) {
      assert.equal(await page.textContent("#fillExisting option:checked"), "mesa.mp4");
      await page.click("#fillRescan");
    } else {
      // Include an unused take under a distinct name. Only mesa should be appended.
      await page.setInputFiles("#extraTakes", [
        {name:"spare.mp4", mimeType:"video/mp4", buffer:await readFile("demo/moonrise.mp4")},
        {name:"mesa.mp4", mimeType:"video/mp4", buffer:await readFile("demo/mesa.mp4")},
      ]);
    }
    await page.waitForSelector("#fillAgain:visible, #fillError:visible");
    assert.equal(await choices.count(), reuse ? 1 : 2, await page.textContent("#fillNote"));
    assert.equal(await page.locator("#fillList input:checked").count(), 0);
    assert.ok(await page.isDisabled("#fillApply"));
  }
  async function apply(missing) {
    await page.click("#fillApply");
    await page.waitForSelector("#fillDialog", {state:"hidden"});
    return session(missing);
  }
  const original = await session([0,2]);
  await scan();
  await choices.nth(1).check();
  assert.equal(await page.textContent("#fillCount"), "48 frames selected");
  const partial = await apply([0]);
  assert.ok(await page.isVisible("#rough"));
  await scan(true);
  await choices.first().check();
  const completed = await apply([]);
  assert.deepEqual(completed.sources, partial.sources);
  assert.deepEqual(completed.segments.slice(1), partial.segments.slice(1));
  await page.click("#undo");
  assert.deepEqual(await session([0]), partial);
  await page.click("#undo");
  assert.deepEqual(await session([0,2]), original);

  await scan();
  await page.check("#fillAll");
  assert.deepEqual(await choices.evaluateAll(items => items.map(i => i.checked)), [true,true]);
  assert.equal(await page.textContent("#fillCount"), "90 frames selected");
  await apply([]);
  assert.ok(await page.isHidden("#rough") && await page.isHidden("#addTakes"));
  assert.ok(await page.isVisible("#goCut") && await page.isEnabled("#goCut"));
  await page.click("#export");
  await page.selectOption("#format", "mlt");
  await page.check("#originalSize");
  const mlt = await page.evaluate(text => {
    const doc = new DOMParser().parseFromString(text, "application/xml");
    const profile = doc.querySelector("profile");
    const entries = Array.from(doc.querySelectorAll("#playlist0 > entry"), entry => {
      const chain = doc.getElementById(entry.getAttribute("producer"));
      return [chain.querySelector('property[name="resource"]').textContent,
        Number(entry.getAttribute("in")), Number(entry.getAttribute("out")) + 1];
    });
    return {size:["width","height"].map(k => Number(profile.getAttribute(k))), entries};
  }, await save("#save"));
  assert.deepEqual(mlt, {size:[640,360], entries:plan.cuts.map(c =>
    [c.source,c.sourceStart,c.sourceStart + c.end - c.start])});
  assert.deepEqual(issues, []);
  console.log("Verified duplicate rejection, selective linking, rescan, undo and full recovery in session and MLT.");
} finally { await browser.close(); }
