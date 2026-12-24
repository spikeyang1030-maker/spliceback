import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { createServer } from "node:http";
import { once } from "node:events";
const page = await readFile("dist/compare/index.html");
const example = await readFile("dist/compare/SpliceBack-comparison.html");
const errors = [];
// A download needs an actual origin. Serve only the two generated files.
const browser = await chromium.launch({channel: process.env.TEST_BROWSER || "chrome"});
const server = createServer((request,response) => {
  const path = request.url.split("?")[0];
  if (path !== "/compare/" && path !== "/compare/SpliceBack-comparison.html") {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200,{"Content-Type":"text/html; charset=utf-8"});
  response.end(path==="/compare/" ? page : example);
});
server.listen(0,"127.0.0.1");
await once(server,"listening");
const source = "http://127.0.0.1:"+server.address().port+"/compare/";
const context = await browser.newContext({acceptDownloads:true});
await context.route(/^https?:/,route => {
  if (route.request().url().startsWith(source)) return route.continue();
  errors.push(route.request().url());
  return route.abort();
});
context.on("page",p=>{
  p.on("pageerror", e=>errors.push(e.message));
  p.on("console",m=>{ if (m.type()==="error") errors.push(m.text().slice(0,200)); });
});
try {
  const p = await context.newPage();
  for (const [width,height,lang] of [[390,844,"zh"],[320,640,"en"],[1366,768,"zh"],[1280,850,"en"],[910,768,"en"],[844,390,"zh"]]) {
    await p.setViewportSize({width,height});
    await p.goto(source+"?w="+width+"#"+lang);
    await p.waitForSelector("#picture[data-frame='55']",{timeout:5000});
    for (const view of [lang,lang==="zh"?"en":"zh"]) {
      assert.equal(await p.getAttribute("html","lang"),view==="zh"?"zh-CN":"en");
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
      const links = await p.locator(".next:visible a").evaluateAll(a=>a.map(el=>el.getAttribute("href")));
      assert.deepEqual(links,["../local/?portrait=1#"+view,"../wide/?reframe=1#"+view]);
      assert.equal(await p.getAttribute(".code","href"),"https://github.com/spikeyang1030-maker/spliceback");
      await p.click("#wide");
      assert.equal(await p.inputValue("#amount"),"100");
      await p.click("#portrait");
      assert.equal(await p.inputValue("#amount"),"0");
      await p.fill("#amount","58");
      await p.click("#language");
    }
    await p.click("#nextFrame");
    await p.waitForSelector("#picture[data-frame='56']");
    await p.click("#prevCut");
    await p.waitForSelector("#picture[data-frame='0']");
    await p.click("#nextCut");
    await p.waitForSelector("#picture[data-frame='55']");
  }
  await p.evaluate(()=>{ location.hash = "en"; });
  await p.waitForSelector("html[lang='en']");
  assert.equal(await p.getAttribute("#picture","data-frame"),"55");
  await p.click("#language");
  assert.equal(new URL(p.url()).hash,"#zh");
  const [file] = await Promise.all([p.waitForEvent("download"),p.click(".save")]);
  assert.equal(file.suggestedFilename(),"SpliceBack-comparison.html");
  assert.ok((await readFile(await file.path())).equals(await readFile(process.argv[2] || ".cache/comparison/edit.html")));
  await context.setOffline(true);
  await p.goto(pathToFileURL(resolve("dist/compare/SpliceBack-comparison.html")).href);
  await p.waitForSelector("#picture[data-frame='0']");
  assert.equal(await p.locator("a").count(),0);
  assert.deepEqual(errors,[]);
  console.log("Verified the bilingual public example, frame 55, both editor links and unchanged offline download.");
} finally {
  server.close();
  await browser.close();
}
