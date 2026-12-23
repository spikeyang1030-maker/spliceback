/** Run after verify_audio_recut.py make. Test the worker with Chrome offline. */
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright-core";
import { toAudioMlt } from "../src/core/export.ts";

const dir = resolve(process.argv[2] ?? ".cache/voice-example");
const input = join(dir, "test.html");
await writeFile(input, '<input type="file" multiple>');
const worker = await build({entryPoints:["src/audio-worker.ts"],platform:"browser",target:"chrome115",
  format:"iife",bundle:true,write:false,minify:true});
const browser = await chromium.launch({channel:"chrome", headless:true});
try {
  const page = await browser.newPage();
  await page.context().setOffline(true);
  await page.goto(pathToFileURL(input).href);
  await page.setInputFiles("input", ["reference.mp4","last-light.mp3"].map(name=>join(dir,name)));
  const edit = await page.evaluate(code=>new Promise((resolve,reject)=>{
    const [camera,mix] = document.querySelector("input").files;
    const url = URL.createObjectURL(new Blob([code],{type:"text/javascript"}));
    const worker = new Worker(url);
    const timer = setTimeout(()=>reject(new Error("Worker timed out")),30000);
    worker.onerror = e=>reject(new Error(e.message));
    worker.onmessage = ({data})=>{
      if (data.error) reject(new Error(data.error));
      if (data.edit) {
        clearTimeout(timer);
        worker.terminate();
        URL.revokeObjectURL(url);
        resolve(data.edit);
      }
    };
    worker.postMessage({camera,mix});
  }),worker.outputFiles[0].text);
  assert.equal(edit.reference.frameCount,162);
  assert.equal(edit.reference.name,"last-light.mp3");
  assert.equal(edit.sources[0].frameCount,240);
  assert.deepEqual(edit.segments.map(s=>[s.start,s.end,s.match?.sourceStart]),[
    [0,42,0],[42,78,56],[78,107,112],[107,162,184],
  ]);
  await writeFile(join(dir,"short.mlt"),toAudioMlt(edit));
  console.log("Offline Chrome recovered four clips from a 6.75-second MP3 and a 10-second video.");
} finally {
  await browser.close();
}
