// Optional integration test. Generate separate, unbundled fixtures as described in docs/field.md.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const folder = resolve(process.argv[2] ?? ".cache/field");
const browser = await chromium.launch({channel:"chrome", headless:true});
try {
  const context = await browser.newContext({offline:true,locale:"en-US"});
  const page = await context.newPage();
  const html = new URL("../dist/SpliceBack.html", import.meta.url);
  let failed = 0;
  for (const name of ["manifest","captioned","proxy","missing"]) {
    const {reference,sources,cuts} = JSON.parse(await readFile(resolve(folder, name+".json"), "utf8"));
    await page.goto(html.href);
    await page.locator('body[data-state="ready"]').waitFor();
    await page.locator("#open").click();
    await page.locator("#refFile").setInputFiles(resolve(folder,reference));
    await page.locator("#srcFiles").setInputFiles(sources.map(file => resolve(folder,file)));
    await page.locator("#start").click();
    await page.locator('body:is([data-state="ready"],[data-state="error"])').waitFor();
    assert.equal(await page.locator("body").getAttribute("data-state"), "ready", await page.locator("#error").textContent());
    await page.locator("#export").click();
    await page.locator("#format").selectOption("otio");
    const [file] = await Promise.all([page.waitForEvent("download"),page.locator("#save").click()]);
    const otio = JSON.parse(await readFile(await file.path(), "utf8"));
    const actual = otio.tracks.children[0].children.map(clip => [
      clip.source_range.duration.value,
      clip.metadata.spliceback.status,
      clip.media_references[clip.active_media_reference_key].target_url,
      clip.source_range.start_time.value,
    ]);
    const expected = cuts.map(c => sources.includes(c.source) ?
      [c.end-c.start, "matched", c.source, c.sourceStart] :
      [c.end-c.start, "missing", reference, c.start]);
    const expand = list => list.flatMap(([length,status,media,offset]) =>
      Array.from({length}, (_,i)=>[status,media,offset+i].join("/")));
    const a = expand(actual), b = expand(expected);
    const exact = b.filter((v,i)=>v===a[i]).length;
    const wrong = a.filter((v,i)=>v!==b[i] && v.startsWith("matched/")).length;
    console.log(name, exact + "/" + b.length, "exact, including fallbacks.", wrong, "incorrectly linked.");
    // A heavily compressed proxy can make adjacent offsets of a slow shot
    // indistinguishable. Check the entire fallback interval and its real
    // candidate rather than forcing a choice between those offsets.
    if (name === "proxy" && actual[2]?.[1] === "ambiguous") {
      const c = cuts[2];
      expected[2] = [c.end-c.start, "ambiguous", reference, c.start];
      await page.locator("#shots button").nth(2).click();
      const time = "00:00:02:03"; // Frame 51 at 24 fps
      const choices = await page.locator("#choice option").allTextContents();
      assert.ok(choices.some(v=>v.includes(c.source) && v.includes(time)));
      await page.keyboard.press("Escape");
      console.log("Proxy shoreline left for review. Correct source and in point offered.");
    }
    if (JSON.stringify(actual)!==JSON.stringify(expected)) {
      failed++;
      console.log({actual,expected});
    }
  }
  assert.equal(failed,0,"Unexpected edits");
} finally {
  await browser.close();
}
