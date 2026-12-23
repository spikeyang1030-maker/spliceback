// Run against the built sample with installed Chrome. No extra media needed.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const html = new URL("../dist/SpliceBack.html", import.meta.url);
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({ locale: "en-US", offline: true });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(html.href);
  await page.waitForSelector('body[data-state="ready"]', { timeout: 120_000 });
  assert.equal(await page.locator("#shots tr").count(), 5);
  assert.ok(await page.isHidden("#shotNav"));

  // Add a cut every three frames, retaining the sample's existing cuts.
  await page.evaluate(() => {
    const slider = document.querySelector("#playhead");
    for (let frame = 3; frame <= Number(slider.max); frame += 3) {
      slider.valueAsNumber = frame;
      slider.dispatchEvent(new Event("input"));
      document.querySelector("#split").click();
    }
  });
  const count = await page.locator("#shots tr").count();
  assert.ok(count >= 80);
  const list = page.locator("#shotList");
  async function check(number) {
    assert.equal(await page.textContent("#shotPosition"), number + " / " + count);
    assert.equal(Number(await page.textContent("#shots .current td:first-child")), number);
    assert.equal(await page.isDisabled("#prevShot"), number === 1);
    assert.equal(await page.isDisabled("#nextShot"), number === count);
    assert.ok(await list.evaluate(box => {
      const row = box.querySelector(".current").getBoundingClientRect();
      return row.top >= box.querySelector("th").getBoundingClientRect().bottom - 1 &&
        row.bottom <= box.getBoundingClientRect().top + box.clientTop + box.clientHeight + 1;
    }), "Selected row must be visible below the sticky header");
  }
  for (const width of [1200, 320]) {
    await page.setViewportSize({ width, height: 740 });
    assert.ok(await page.isVisible("#shotNav"));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const y = await page.evaluate(() => { window.scrollTo(0, 100); return scrollY; });
    const slider = page.locator("#playhead");
    await slider.press("Home");
    await check(1);
    await slider.press("End");
    await check(count);
    const x = await list.evaluate(box => {
      box.scrollTop = 0;
      box.scrollLeft = box.scrollWidth;
      return box.scrollLeft;
    });
    await slider.press("ArrowLeft");
    assert.equal(await list.evaluate(box => box.scrollTop), 0, "Stay put within the same shot");
    await slider.press("Shift+ArrowLeft");
    await check(count - 1);
    assert.equal(await list.evaluate(box => box.scrollLeft), x);
    await slider.press("Shift+ArrowRight");
    await check(count);
    await page.locator("#strip button").nth(40).evaluate(button => button.click());
    await check(41);
    await slider.press("Home");
    assert.equal(await page.evaluate(() => scrollY), y);
    await page.click("#nextShot");
    await check(2);
    await page.click("#prevShot");
    await check(1);
    await page.locator("#strip button").nth(40).evaluate(button => button.click());
    await check(41);
    await page.click("#lang");
    await check(41);
    assert.equal(await page.textContent("#prevShot"), width === 1200 ? "上一镜头" : "Previous shot");
  }
  await page.click("#shots .current button");
  await page.keyboard.press("Shift+ArrowRight");
  await page.selectOption("#choice", { label: "Use the finished export" });
  await page.click("#apply");
  await check(41);
  await page.click("#undo");
  await check(41);
  assert.deepEqual(errors, []);
  console.log("Shot navigation passed at 1200px and 320px with", count, "shots");
} finally {
  await browser.close();
}
