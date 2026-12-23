// Run with Node and installed Chrome. RESTORE_SCREENSHOTS=1 saves full-page previews.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const url = new URL("../docs/restore/index.html", import.meta.url);
const publicUrl = "https://spikeyang1030-maker.github.io/spliceback/restore/";
const output = fileURLToPath(new URL("../.cache/restore-qa/", import.meta.url));
if (process.env.RESTORE_SCREENSHOTS) await mkdir(output, { recursive: true });

async function compare(page, mobile) {
  const wipe = page.locator("#wipe");
  assert.deepEqual(await wipe.evaluate(el => [el.type, el.min, el.max, el.value]), ["range", "0", "100", "50"]);
  await wipe.scrollIntoViewIfNeeded();
  const { x, y, width, height } = await wipe.boundingBox();
  const point = fraction => ({ x: x + width * fraction, y: y + height / 2 });
  // The same central patch should change even though neither divider is in it.
  const patch = () => page.screenshot({ clip: {
    x: x + width * .4, y: y + height * .4, width: width * .2, height: height * .2
  }});
  const session = mobile && await page.context().newCDPSession(page);
  const touch = (type, ...touchPoints) => session.send("Input.dispatchTouchEvent", { type, touchPoints });
  const move = fraction => mobile ? touch("touchMove", point(fraction)) :
    page.mouse.move(x + width * fraction, y + height / 2, { steps: 6 });
  if (mobile) await touch("touchStart", point(.5));
  else {
    await move(.5);
    await page.mouse.down();
  }
  await move(.15);
  assert.ok(Number(await wipe.inputValue()) < 25);
  const render = await patch();
  await move(.85);
  if (mobile) await touch("touchEnd");
  else await page.mouse.up();
  assert.ok(Number(await wipe.inputValue()) > 75);
  const proxy = await patch();
  assert.ok(!proxy.equals(render), "Dragging left and right produced identical pixels");
  await wipe.press("End");
  assert.equal(await wipe.inputValue(), "100");
  assert.ok(proxy.equals(await patch()), "Expected the edit at 100%");
  await wipe.press("Home");
  assert.equal(await wipe.inputValue(), "0");
  assert.ok(render.equals(await patch()), "Expected the new render at 0%");
  await wipe.press("ArrowRight");
  assert.equal(await wipe.inputValue(), "1");
  await wipe.fill("50");
}

async function check(width, locale) {
  const mobile = width < 600;
  const page = await browser.newPage({
    viewport: { width, height: 840 }, locale, offline: true, isMobile: mobile, hasTouch: mobile
  });
  page.setDefaultTimeout(6500);
  const issues = [];
  page.on("pageerror", e => issues.push(e.message));
  page.on("request", r => { if (/^https?:/.test(r.url())) issues.push(r.url()); });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: {
      writeText: async text => { window.sharedLink = text; }
    }});
    document.execCommand = () => false;
  });
  await page.goto(url.href);
  const shots = page.locator("#shots button[data-id]");
  const ids = await shots.evaluateAll(buttons => buttons.map(b => b.dataset.id));
  assert.deepEqual(ids, ["skyline", "forest", "geese"]);
  async function layout(zh) {
    assert.equal(await page.locator("html").getAttribute("lang"), zh ? "zh-CN" : "en");
    assert.match(await page.locator("h1").innerText(), zh ? /同一帧/ : /Same frame/i);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    if (width <= 940) {
      const main = await page.locator("main").boundingBox();
      assert.ok((await page.locator("#screen").boundingBox()).width >= main.width * .9,
        "Comparison should span the single-column layout");
    }
  }
  async function frame(id) {
    assert.equal(await page.locator('#shots [aria-pressed="true"]').getAttribute("data-id"), id);
    for (const [key, w, h] of [["proxy", 640, 360], ["render", 1280, 720]]) {
      const image = page.locator("#" + key);
      assert.equal(await image.evaluate(el => el.src), new URL(id + "-" + key + ".png", url).href);
      assert.deepEqual(await image.evaluate(async el => {
        await el.decode();
        return [el.naturalWidth, el.naturalHeight];
      }), [w, h]);
    }
    assert.equal(await page.locator("#problem").isVisible(), false);
  }
  const zh = locale.startsWith("zh");
  async function snapshot(suffix = "") {
    if (process.env.RESTORE_SCREENSHOTS) {
      await page.screenshot({ path: output + width + suffix + ".png", fullPage: true });
    }
  }
  await frame("skyline");
  await layout(zh);
  await snapshot();
  await compare(page, mobile);
  const zoom = page.locator("#zoom");
  await zoom.click();
  assert.equal(await zoom.getAttribute("aria-pressed"), "true");
  assert.equal((await page.locator("#render").boundingBox()).width, 2560);
  await layout(zh);
  await snapshot("-zoom");
  const crop = page.locator("#crop");
  const start = await crop.boundingBox();
  await page.locator("#map").press("ArrowRight");
  assert.ok((await crop.boundingBox()).x > start.x);
  await page.locator("#map").press("Enter");
  assert.ok(Math.abs((await crop.boundingBox()).x - start.x) < .5, "Enter should recenter the preview");
  await zoom.click();
  assert.equal(await zoom.getAttribute("aria-pressed"), "false");
  await page.locator("#language").click();
  await layout(!zh);
  for (const id of ids) {
    await page.locator(`#shots button[data-id="${id}"]`).click();
    await page.waitForURL(url.href + "#" + id);
    await frame(id);
    await layout(!zh);
  }
  await page.locator("#share").click();
  const expected = publicUrl + "#" + ids.at(-1);
  assert.equal(await page.evaluate(() => window.sharedLink), expected);
  await page.reload();
  await frame(ids.at(-1));
  await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw new Error("Denied"); }; });
  await page.locator("#share").click();
  await page.locator("#link").waitFor();
  assert.equal(await page.locator("#link").inputValue(), expected);
  assert.deepEqual(issues, []);
  await page.close();
  console.log(`Verified offline comparison, zoom, languages and shot links at ${width}px.`);
}

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  for (const width of [1280, 940, 390, 320]) await check(width, width === 940 || width === 390 ? "zh-CN" : "en-US");
} finally {
  await browser.close();
}
