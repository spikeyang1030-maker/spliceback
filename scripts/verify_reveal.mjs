// node scripts/verify_reveal.mjs docs/reveal
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright-core";

assert.ok(process.argv[2], "Usage: node scripts/verify_reveal.mjs <directory>");
const origin = "https://reveal.test";
const assets = new Map();
for (const [name, contentType] of [
  ["index.html", "text/html; charset=utf-8"],
  ["compare.mp4", "video/mp4"],
  ["poster.jpg", "image/jpeg"],
  ["shots.jpg", "image/jpeg"],
  ["reveal.css", "text/css; charset=utf-8"],
  ["reveal.js", "text/javascript; charset=utf-8"],
  ["take.js", "text/javascript; charset=utf-8"],
  ...["skyline", "geese", "station"].map(name=>["takes/"+name+".mp4","video/mp4"]),
]) {
  assets.set("/" + name, {contentType, body: await readFile(resolve(process.argv[2], name))});
}

// Independent of the page's timeline. Each interval ends before the next cut.
const shots = [[0, 55, 47], [55, 118, 159], [118, 185, 292], [185, 240, 398]];

async function input(page, selector, value) {
  await page.locator(selector).evaluate((el, value) => {
    if (el.type !== "range" || el.disabled) throw new Error("Inactive range: " + el.id);
    el.value = String(value);
    if (el.valueAsNumber !== value) throw new Error("Value out of range: " + value);
    el.dispatchEvent(new Event("input", {bubbles:true}));
  }, value);
}

function ready(video) {
  if (video.error) throw new Error("Reference decode failed: " + video.error.message);
  return !video.seeking && video.readyState >= video.HAVE_CURRENT_DATA;
}

async function measure({video, frame, amount, left}) {
  // Allow an input handler scheduled with requestAnimationFrame to paint.
  await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  const canvas = document.querySelector("#picture");
  if (canvas.width !== 640 || canvas.height !== 360 || canvas.dataset.frame !== String(frame)) {
    throw new Error("Unexpected canvas dimensions or frame at " + frame);
  }
  const box = document.querySelector("#guide");
  const bounds = canvas.getBoundingClientRect(), outline = box.getBoundingClientRect();
  if (box.hidden !== (amount === 100) || (!box.hidden && (
      Math.abs(outline.x-bounds.x-bounds.width*left/640) > .5 ||
      Math.abs(outline.width-bounds.width*202/640) > .5))) {
    throw new Error("Incorrect crop outline at frame "+frame);
  }
  const reference = new OffscreenCanvas(842, 360).getContext("2d");
  reference.drawImage(video, 0, 0);
  const source = reference.getImageData(0, 0, 842, 360).data;
  const actual = canvas.getContext("2d").getImageData(0, 0, 640, 360).data;
  const start = amount === 0 ? left : 0;
  const width = amount === 0 ? 202 : 640;
  const offset = amount === 0 ? 640 : 0;
  let error = 0, badBars = 0;
  for (let y = 0; y < 360; y++) {
    for (let x = 0; x < 640; x++) {
      const i = (y * 640 + x) * 4;
      if (actual[i+3] !== 255) throw new Error("Transparent pixel at " + [x, y]);
      if (x < start || x >= start + width) {
        if (actual[i] !== 16 || actual[i+1] !== 19 || actual[i+2] !== 22) badBars++;
        continue;
      }
      const j = (y * 842 + offset + x - start) * 4;
      for (let c = 0; c < 3; c++) error += Math.abs(actual[i+c] - source[j+c]);
    }
  }
  return {mae:error / (width * 360 * 3), badBars, overflow:document.documentElement.scrollWidth - innerWidth};
}

// A seeked event announces a time change, but the first canvas read can
// still see the previous picture. Simulate this delayed surface separately
// from the real decoder and leave the reference video untouched.
async function delayedPicture(page) {
  await page.evaluate(()=>{
    const film = document.querySelector("#film");
    const prior = document.createElement("canvas");
    prior.width = 842;
    prior.height = 360;
    prior.getContext("2d").drawImage(film,0,0);
    // Also exercise platforms that do not report a presentation timestamp.
    Object.defineProperty(film,"requestVideoFrameCallback",{value:undefined});
    let busy = false;
    film.addEventListener("seeked",()=>{
      busy = true;
      requestAnimationFrame(()=>{ busy = false; });
    },true);
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function(image,...args) {
      return draw.call(this, image===film && busy ? prior : image, ...args);
    };
  });
  await input(page,"#seek",185);
  await page.waitForSelector('#picture[data-frame="185"]');
  const film = await page.locator("#film").elementHandle();
  const {mae} = await page.evaluate(measure,{video:film,frame:185,amount:100,left:398});
  assert.ok(mae<=2,"After a delayed seek, still showing the preceding shot. RGB MAE "+mae);

  // Supersede a paused seek before it gets to paint. A callback from that
  // request must never overwrite the final choice, even on a repeated seek.
  await page.evaluate(()=>{
    const film=document.querySelector("#film");
    const seek=document.querySelector("#seek");
    function jump(n) {
      seek.value=String(n);
      seek.dispatchEvent(new Event("input",{bubbles:true}));
    }
    film.addEventListener("seeked",()=>jump(55),{once:true});
    jump(118);
  });
  await page.waitForSelector('#picture[data-frame="55"]');
  await input(page,"#seek",55);
  await page.waitForFunction(()=>!document.querySelector("#film").seeking && !document.querySelector("#explore").disabled);
  const final = await page.evaluate(measure,{video:film,frame:55,amount:100,left:159});
  assert.ok(final.mae<=2,"Overlapping seek or same-frame seek left stale pixels");
  assert.equal(await page.inputValue("#seek"),"55");
}

async function check(context, width, lang) {
  const page = await context.newPage();
  const issues = [];
  page.on("pageerror", e => issues.push(e.message));
  await page.setViewportSize({width, height:800});
  await page.goto(origin + "/#" + lang);
  await page.waitForSelector('#picture[data-frame="55"]');
  assert.equal((await page.locator("html").getAttribute("lang"))?.split("-")[0], lang);
  if (width === 1280) {
    for (const w of [921,1024,1366,1440,1280]) {
      await page.setViewportSize({width:w,height:768});
      const [lines, bottom, overflow] = await page.evaluate(()=>{
        const heading = document.querySelector("h1");
        return [Math.round(heading.offsetHeight / parseFloat(getComputedStyle(heading).lineHeight)),
          document.querySelector("#explore").getBoundingClientRect().bottom, document.body.scrollWidth-innerWidth];
      });
      assert.equal(lines,2,lang+" title at "+w);
      assert.ok(bottom<=768 && overflow<=0,lang+" shot explorer at "+w);
    }
  }
  for (const [id,path] of [["keyframes","keyframes/"],["track","wide/?track=1"],
      ["link","wide/?find=geese"],["own","local/?portrait=1"]]) {
    const target = page.locator("#"+id);
    assert.ok(await target.isVisible());
    assert.equal(await target.getAttribute("href"),"https://spikeyang1030-maker.github.io/spliceback/"+path+"#"+lang);
  }

  // A detached second decoder seeks to the middle of each requested frame.
  const video = await page.evaluateHandle(() => {
    const v = document.createElement("video");
    v.preload = "auto";
    v.src = "/compare.mp4";
    return v;
  });
  await page.waitForFunction(ready, video);
  assert.deepEqual(await video.evaluate(v => [v.videoWidth, v.videoHeight, v.duration]), [842, 360, 10]);
  for (const [start, end, left] of shots) {
    for (const frame of [start, end - 1]) {
      await input(page, "#seek", frame);
      await page.waitForSelector(`#picture[data-frame="${frame}"]`);
      await video.evaluate((v, frame) => { v.currentTime = (frame + 0.5) / 24; }, frame);
      await page.waitForFunction(ready, video);
      for (const amount of [0, 100]) {
        await input(page, "#amount", amount);
        const {mae, badBars, overflow} = await page.evaluate(measure, {video, frame, amount, left});
        const label = `${width}px #${lang} frame=${frame} amount=${amount} x=${amount ? 0 : left}`;
        console.log(`${label} RGB MAE=${mae.toFixed(4)} wrong bar pixels=${badBars} overflow=${overflow}px`);
        assert.ok(overflow <= 0, label + " horizontal overflow");
        assert.equal(badBars, 0, label + " expected #101316 outside portrait");
        assert.ok(mae <= 2, label + " RGB MAE exceeds 2");
      }
    }
  }
  if (width===320 && lang==="zh") await delayedPicture(page);
  assert.deepEqual(issues, []);
  await page.close();
}

function respond(route) {
  const url = new URL(route.request().url());
  const asset = assets.get(url.pathname === "/" ? "/index.html" : url.pathname);
  if (url.origin !== origin || !asset) return route.abort();
  const range = route.request().headers().range;
  if (!range) return route.fulfill(asset);
  const [,from,end] = /^bytes=(\d+)-(\d*)$/.exec(range);
  const total = asset.body.length, start = Number(from);
  const last = end ? Math.min(total-1,Number(end)) : total-1;
  return route.fulfill({
    status:206,contentType:asset.contentType,body:asset.body.subarray(start,last+1),
    headers:{"accept-ranges":"bytes","content-range":`bytes ${start}-${last}/${total}`},
  });
}

async function interact(browser) {
  const context = await browser.newContext({offline:true, serviceWorkers:"block",
    viewport:{width:375,height:812},isMobile:true,hasTouch:true,locale:"en-US"});
  let mode = "normal";
  await context.route("**/*",route=>{
    const url = new URL(route.request().url());
    const asset = assets.get(url.pathname === "/" ? "/index.html" : url.pathname);
    if (url.origin !== origin || !asset) return route.abort();
    if (url.pathname === "/compare.mp4") {
      if (mode === "fail") return route.abort();
      if (mode === "whole") return route.fulfill(asset);
    }
    return respond(route);
  });
  const page = await context.newPage();
  const issues = [];
  page.on("pageerror",error=>issues.push(error.message));
  const at = n=>page.waitForSelector('#picture[data-frame="'+n+'"]');
  const pressed = i=>page.locator("#shots button").nth(i).getAttribute("aria-pressed");
  await page.goto(origin+"/?f=184&wide=0#zh");
  await at(184);
  assert.equal(await pressed(2),"true");
  assert.equal(await page.inputValue("#amount"),"0");
  assert.equal(await page.textContent("#source"),"station.mp4");
  assert.equal(await page.textContent("#counter"),"成片 184 → 原片 75");
  const rect = await page.locator("#picture").boundingBox();
  const cdp = await context.newCDPSession(page);
  const touch = (type,fraction) => cdp.send("Input.dispatchTouchEvent",{type,
    touchPoints:type==="touchEnd"?[]:[{x:rect.x+rect.width*fraction,y:rect.y+rect.height*.5}]});
  await touch("touchStart",.2);
  for (const x of [.35,.55,.86]) await touch("touchMove",x);
  // Rest the finger before lifting. A high-velocity fling in Chrome
  // consumes the following tap to stop inertial scrolling.
  await page.waitForTimeout(200);
  await touch("touchMove",.862);
  await touch("touchEnd");
  assert.ok(Math.abs(Number(await page.inputValue("#amount"))-86)<=1);
  await page.tap("#wide");
  assert.equal(await page.inputValue("#amount"),"100");
  await page.tap("#portrait");
  assert.equal(await page.inputValue("#amount"),"0");
  await page.focus("#amount");
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.inputValue("#amount"),"1");
  await page.tap("#language");
  assert.equal(await page.getAttribute("html","lang"),"en");
  assert.ok((await page.getAttribute("#link","href")).endsWith("/wide/?find=geese#en"));
  assert.ok((await page.getAttribute("#own","href")).endsWith("/local/?portrait=1#en"));
  assert.ok((await page.getAttribute("#track","href")).endsWith("/wide/?track=1#en"));
  assert.ok((await page.getAttribute("#keyframes","href")).endsWith("/keyframes/#en"));
  await page.focus("#seek");
  await page.keyboard.press("ArrowRight");
  await at(185);
  assert.equal(await pressed(3),"true");
  assert.equal(await page.textContent("#counter"),"Edit 185 → Take 127");
  // Keep the test isolated from the machine's real clipboard.
  await page.evaluate(()=>Object.defineProperty(navigator,"clipboard",{configurable:true,
    value:{writeText:async text=>{ window.copied = text; }}}));
  await page.tap("#share");
  const copied = await page.evaluate(()=>window.copied);
  assert.equal(copied,"https://spikeyang1030-maker.github.io/spliceback/reveal/?f=185&wide=1#en");
  await page.evaluate(()=>Object.defineProperty(navigator,"clipboard",{value:null}));
  await page.tap("#share");
  const frameLink = await page.inputValue("#copy");
  assert.equal(frameLink,copied);
  for (const [i,n] of [0,55,118,185].entries()) {
    await page.locator("#shots button").nth(i).tap();
    await at(n);
    assert.ok(await page.isHidden("#copy"));
    assert.equal(await pressed(i),"true");
  }
  await input(page,"#seek",115);
  await at(115);
  await page.tap("#play");
  await page.waitForFunction(()=>Number(document.querySelector("#picture").dataset.frame)>=120);
  await page.tap("#play");
  assert.ok(await page.locator("#film").evaluate(v=>v.paused));
  assert.equal(await pressed(2),"true");
  await input(page,"#seek",237);
  await at(237);
  await page.tap("#play");
  await page.waitForFunction(()=>document.querySelector("#film").ended);
  await at(239);
  await page.tap("#play");
  await page.waitForFunction(()=>Number(document.querySelector("#picture").dataset.frame)<55);
  await page.tap("#play");
  assert.equal(await pressed(0),"true");

  // Simulate static hosting without byte ranges and a failed first request.
  mode = "whole";
  await page.goto(origin+"/?f=185&wide=1#en");
  await at(185);
  assert.equal(await page.inputValue("#amount"),"1");
  await input(page,"#seek",54);
  await at(54);
  mode = "fail";
  await page.goto(origin+"/?f=999&wide=-42#zh");
  await page.waitForSelector("#retry:visible");
  for (const id of ["play","seek","shots button"]) assert.ok(await page.isDisabled("#"+id));
  assert.equal(await page.inputValue("#seek"),"55");
  await page.waitForSelector("#guide:visible");
  assert.equal(await page.inputValue("#amount"),"58");
  assert.equal(await page.getAttribute("#picture","data-frame"),null);
  await page.tap("#wide");
  assert.ok(await page.isHidden("#guide"));
  mode = "normal";
  await page.tap("#retry");
  await at(55);
  assert.ok(await page.isHidden("#status"));
  assert.ok(await page.isEnabled("#seek"));
  await page.setViewportSize({width:375,height:600});
  const before = await page.inputValue("#amount");
  const screen = await page.locator("#picture").boundingBox();
  const move = (type,dy)=>cdp.send("Input.dispatchTouchEvent",{type,
    touchPoints:[{x:screen.x+60,y:screen.y+145-dy}]});
  await move("touchStart",0);
  for (const dy of [16,42,65,100]) await move("touchMove",dy);
  await touch("touchEnd");
  await page.waitForFunction(()=>scrollY>10);
  assert.equal(await page.inputValue("#amount"),before);
  assert.deepEqual(issues,[]);
  await context.close();
  console.log("Touch, keyboard, shot selection, frame links, pause, replay, whole-file fallback and retry passed.");
}

async function originalFootage(browser) {
  const context = await browser.newContext({offline:true,serviceWorkers:"block",
    viewport:{width:320,height:700},hasTouch:true,isMobile:true,locale:"en-US"});
  const seen = [], issues = [];
  let missing = false;
  await context.route("**/*",route=>{
    const path = new URL(route.request().url()).pathname;
    if (path.startsWith("/takes/")) {
      seen.push(path);
      if (missing) return route.fulfill({status:404,body:""});
    }
    return respond(route);
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror",e=>issues.push(e.message));
  const at = n=>page.waitForSelector('#picture[data-frame="'+n+'"]');
  const site = "https://spikeyang1030-maker.github.io/spliceback/";
  const checkFrame = async (n, inside=false)=>{
    await page.waitForSelector((inside?"#locate":"#extend")+":visible");
    assert.equal(await page.inputValue("#takeSeek"),String(n));
    assert.equal(await page.locator("#original").evaluate(v=>Math.floor(24*v.currentTime)),n);
    assert.match(await page.textContent("#takeFrame"),new RegExp(" "+n+"$"));
    assert.ok(await page.locator("#takePanel").evaluate(d=>d.scrollWidth<=d.clientWidth));
    assert.equal(await page.isVisible("#extend"),!inside);
    assert.equal(await page.isVisible("#locate"),inside);
  };
  await page.goto(origin+"/#en");
  await at(55);
  assert.deepEqual(seen,[]);
  assert.equal(await page.getAttribute("#bundle","href"),site+"reveal/SpliceBack-timeline.zip");
  for (const [i,[start,first,last,total,name]] of [
    [0,8,62,193,"skyline"], [55,52,114,200,"geese"],
    [118,9,75,300,"station"], [185,127,181,193,"skyline"],
  ].entries()) {
    await page.locator("#shots button").nth(i).tap();
    await at(start);
    await page.tap("#explore");
    const head = Math.max(0,first-48), tail = Math.min(total-1,last+48);
    await checkFrame(head);
    assert.equal(await page.textContent("#takeTitle"),name+".mp4");
    assert.equal(seen.at(-1),"/takes/"+name+".mp4");
    assert.equal(await page.getAttribute("#extend","href"),site+"wide/?extend="+start+"-"+head+"#en");
    const y = async ()=>(await page.locator("#takeSeek").boundingBox()).y;
    const top = await y();
    await page.tap("#tail");
    await checkFrame(tail);
    assert.equal(await page.getAttribute("#extend","href"),site+"wide/?extend="+start+"-"+tail+"#en");
    assert.equal(await page.isDisabled("#takeNext"),tail===total-1);
    await page.tap("#takePrev");
    await checkFrame(tail-1);
    await page.tap("#takeNext");
    await checkFrame(tail);
    await page.tap("#head");
    await checkFrame(head);
    assert.equal(await page.isDisabled("#takePrev"),head===0);
    for (const n of [first-1,last+1,first,last]) {
      await input(page,"#takeSeek",n);
      await checkFrame(n,n>=first && n<=last);
      assert.equal(await y(),top,"Keep the scrubber still while switching between actions");
    }
    await page.tap("#locate");
    await at(start+last-first);
  }
  await page.goto(origin+"/?f=55&source=4#zh");
  await checkFrame(4);
  assert.equal(await page.textContent("#part"),"入点前 48 帧");
  await page.evaluate(()=>Object.defineProperty(navigator,"clipboard",{configurable:true,
    value:{writeText:async text=>{ window.copied = text; }}}));
  await page.tap("#copyTake");
  const link = site+"reveal/?f=55&source=4#zh";
  assert.equal(await page.evaluate(()=>window.copied),link);
  await page.evaluate(()=>Object.defineProperty(navigator,"clipboard",{value:null}));
  await page.tap("#copyTake");
  assert.equal(await page.inputValue("#takeLink"),link);
  await page.tap("#takePlay");
  await page.waitForFunction(()=>document.querySelector("#takeSeek").valueAsNumber>8);
  assert.ok(await page.isDisabled("#copyTake"));
  assert.ok(await page.isHidden("#extend"));
  await page.tap("#takePlay");
  await page.waitForSelector("#copyTake:enabled");
  await page.keyboard.press("Escape");
  await page.waitForFunction(()=>!document.querySelector("#original").hasAttribute("src"));
  const requests = seen.length;
  for (const search of ["?f=55&source=200","?f=55&source=0&source=1","?source=10"]) {
    await page.goto(origin+"/"+search+"#zh");
    await at(55);
    assert.ok(await page.isHidden("#takePanel"));
  }
  assert.equal(seen.length,requests);
  missing = true;
  await page.tap("#explore");
  await page.waitForFunction(()=>document.querySelector("#takeLoading").textContent.includes("失败"));
  assert.ok(await page.isDisabled("#takeSeek"));
  await page.tap("#back");
  missing = false;
  await page.tap("#explore");
  await checkFrame(4);
  assert.deepEqual(issues,[]);
  await context.close();
  console.log("On-demand takes, four cut ranges, link, pause, relink to edit and missing source recovery passed.");
}

const browser = await chromium.launch({channel:process.env.TEST_BROWSER || "chrome"});
try {
  const context = await browser.newContext({offline:true, serviceWorkers:"block", locale:"en-US"});
  await context.route("**/*", respond);
  await interact(browser);
  await originalFootage(browser);
  for (const width of [320, 390, 1280]) {
    for (const lang of ["zh", "en"]) await check(context, width, lang);
  }
} finally {
  await browser.close();
}
