/** Test the single-file recut workflow offline. Leave the actual browser
 * downloads for independent, frame-by-frame checks. */
import assert from "node:assert/strict";
import { mkdir,readFile,writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { unzipSync } from "fflate";

const root=new URL("../",import.meta.url);
const local=path=>fileURLToPath(new URL(path,root));
const app=process.argv[2]||new URL("dist/SpliceBack-Cut.html",root).href;
const review=process.argv[3]||new URL("dist/SpliceBack.html",root).href;
const {sources,reference}=JSON.parse(await readFile(local("demo/manifest.json"),"utf8"));
const media=name=>local("demo/"+name);
const dir=local(".cache/movie/");
await mkdir(dir,{recursive:true});
const browser=await chromium.launch({channel:"chrome"});
const errors=[];
async function tab(width,locale) {
  const page=await browser.newPage({offline:true,locale,viewport:{width,height:width===1366?768:844},hasTouch:width<600});
  page.setDefaultTimeout(20000);
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(!/^(file|blob|data):/.test(r.url()))errors.push(r.url());});
  return page;
}
async function download(page,control,name) {
  const [file]=await Promise.all([page.waitForEvent("download"),page.click(control)]);
  if(name) assert.equal(file.suggestedFilename(),name);
  return readFile(await file.path());
}
async function load(page,takes,session) {
  await page.click("#open");
  await page.setInputFiles("#finished",media(reference));
  await page.setInputFiles("#takes",takes.map(media));
  await page.setInputFiles("#session",session?[{name:"project.json",mimeType:"application/json",buffer:session}]:[]);
  await page.click("#pick .primary");
  await page.locator("#busy").waitFor({state:"hidden"});
}
async function launch(width,locale) {
  const p=await tab(width,locale);
  await p.goto(app);
  await p.waitForSelector("#desk");
  assert.equal(await p.locator(".tile").count(),5);
  assert.equal(await p.inputValue("#in"),"62");
  assert.equal(await p.inputValue("#out"),"118");
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
  const button=await p.locator("#bring").boundingBox();
  assert.ok(button.y+button.height<620);
  return p;
}
async function frame(p,expected) {
  await p.waitForFunction(n=>{
    const v=document.querySelector("#picture");
    return v.readyState>=2 && v.paused && !v.seeking && Math.floor(v.currentTime*24)===n;
  },expected);
}
async function render(p,path,frames) {
  await p.click("#render");
  await p.waitForFunction(()=>!document.querySelector("#delivery").hidden || !document.querySelector("#limit").hidden);
  assert.equal(await p.isVisible("#limit"),false,await p.textContent("#limit"));
  await p.waitForFunction(n=>Math.abs(document.querySelector("#result").duration*24-n)<.01,frames);
  const bytes=await download(p,"#download","SpliceBack-recut.mp4");
  await writeFile(dir+path,bytes);
}
try {
  for(const width of [320,390,810,1366]){
    const p=await launch(width,width===390?"zh-CN":"en-US");
    await frame(p,62);
    const originalWidth=(await p.locator(".tile").last().boundingBox()).width;
    if(width<600) await p.tap("#bring"); else await p.click("#bring");
    assert.equal(await p.inputValue("#in"),"14");
    assert.equal(await p.innerText("#duration"),"10.00 s → 12.00 s");
    assert.ok((await p.locator(".tile").last().boundingBox()).width>originalWidth);
    await p.click("#inPlus");
    await frame(p,15);
    await p.click("#inMinus");
    await frame(p,14);
    assert.ok(await p.isVisible("#reveal"));
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
    if(width===1366) {
      await p.click("#project");
      const zip=await download(p,"#save","SpliceBack-recut.zip");
      const files=unzipSync(zip);
      assert.deepEqual(Object.keys(files).sort(),[...sources,"LICENSE.txt","recut.csv","recut.mlt"].sort());
      for(const name of sources) assert.ok(Buffer.from(files[name]).equals(await readFile(media(name))));
      const xml=Buffer.from(files["recut.mlt"]).toString();
      assert.ok(!xml.includes(reference) && xml.includes('in="14" out="117"'));
      assert.match(Buffer.from(files["recut.csv"]).toString(),/184,288,matched,"moonrise\.mp4",14,118,\r\n$/);
      await writeFile(dir+"demo.zip",zip);
      await p.click("#render");
      await p.keyboard.press("Escape");
      await p.locator("#packing").waitFor({state:"hidden"});
      assert.ok(await p.isHidden("#delivery"));
      await render(p,"demo.mp4",288);
      await p.click("#play");
      assert.ok(await p.locator("#result").evaluate(v=>v.paused));
    }
    // Moving the out point before the old in point must not invert a shot.
    await p.press("#out","Home");
    await frame(p,14);
    assert.ok(await p.isDisabled("#bring"));
    assert.ok(await p.isHidden("#delivery"));
    await p.click("#reset");
    await frame(p,62);
    await p.click("#lang");
    await p.locator(".tile").first().click();
    await frame(p,24);
    await p.click("#outMinus");
    await frame(p,64);
    await p.click("#reset");
    console.log(width+"px: chose shot, extended, nudged, checked a one-frame trim and reset.");
    if(width!==1366){await p.close();continue;}
    await p.click("#lang");
    await load(p,[...sources].reverse());
    assert.ok(await p.isHidden("#problem"));
    await p.locator(".tile").last().click();
    await p.click("#inMinus");
    // Drop one decoded picture after the first few have already been
    // encoded. The independent Python check verifies every recovered frame.
    let dropped = 0;
    p.on("console", m => { if (m.text()==="dropped-test-frame") dropped++; });
    await p.evaluate(()=>{
      const create = URL.createObjectURL;
      URL.createObjectURL = blob => {
        if (blob.type !== "text/javascript") return create(blob);
        URL.createObjectURL = create;
        const hook = `let dropped = false;
          self.VideoDecoder = class extends VideoDecoder {
            constructor(init) {
              super({...init,output(frame) {
                if (!dropped && Math.round(frame.timestamp * 24 / 1e6) === 31) {
                  dropped = true;
                  console.log("dropped-test-frame");
                  frame.close();
                } else init.output(frame);
              }});
            }
          };\n`;
        return create(new Blob([hook,blob],{type:blob.type}));
      };
    });
    await render(p,"one-frame.mp4",241);
    assert.equal(dropped,1);
    await p.click("#project");
    const own=unzipSync(await download(p,"#save"));
    assert.deepEqual(Object.keys(own).sort(),["recut.csv","recut.mlt"]);
    // Omit the last take. Review the incomplete result in the other editor.
    const partial=sources.filter(n=>n!=="moonrise.mp4");
    p.once("dialog",d=>d.accept());
    await load(p,partial);
    assert.match(await p.textContent("#retained"),/reference\.mp4/);
    assert.ok(await p.isVisible("#delivery"));
    const pending=await download(p,"#sendReview","review.spliceback.json");
    assert.equal(JSON.parse(pending).frame,184);
    const full=await tab(1280,"en-US");
    await full.goto(review);
    await full.waitForSelector("#workspace");
    await full.click("#open");
    await full.click("#resume");
    await full.setInputFiles("#sessionFile",{name:"project.json",mimeType:"application/json",buffer:pending});
    await full.waitForSelector("#mediaDrop");
    await full.setInputFiles("#relinkMedia",[...partial,reference].map(media));
    await full.click("#restore");
    await full.locator("#projectFile").waitFor({state:"hidden"});
    await full.waitForSelector("#pending");
    await full.click("#pending");
    // Substitute an alternate camera take for the missing lighthouse.
    await full.selectOption("#choice",{label:"mesa.mp4"});
    await full.fill("#frame","31");
    await full.click("#apply");
    await full.click("#saveSession");
    const saved=await download(full,"#saveProgress");
    await full.close();
    p.once("dialog",d=>d.accept());
    await load(p,partial.reverse(),saved);
    assert.ok(await p.isHidden("#problem"),await p.innerText("#error"));
    assert.ok(await p.isHidden("#delivery"));
    await p.locator(".tile").last().click();
    assert.equal(await p.innerText("#source"),"mesa.mp4 · 24.00 fps");
    await frame(p,31);
    assert.equal(await p.inputValue("#session"),"");
    await p.close();
    console.log("Imported sources, rendered a one-frame extension and round-tripped a manual substitution.");
  }
  assert.deepEqual(errors,[]);
} finally {await browser.close();}
