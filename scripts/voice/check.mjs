/** Score the browser worker offline. Ground truth stays in Node. */
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright-core";

const root = join(import.meta.dirname, "../../.cache/voice-repeat");
const step = 48000 / 25;

async function recover(page, code, dir, file) {
  await page.setInputFiles("input", [join(dir, "camera.mp4"), join(dir, file)]);
  return page.evaluate(async code => {
    const [camera, mix] = document.querySelector("input").files;
    const url = URL.createObjectURL(new Blob([code], {type:"text/javascript"}));
    const worker = new Worker(url);
    let timer;
    try {
      return await new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error("Worker timed out")), 30000);
        worker.onerror = e => reject(new Error(e.message));
        worker.onmessage = ({data}) => {
          if (data.error) reject(new Error(data.error));
          if (data.edit) resolve(data.edit);
        };
        worker.postMessage({camera, mix});
      });
    } finally {
      clearTimeout(timer);
      worker.terminate();
      URL.revokeObjectURL(url);
    }
  }, code);
}

function score({reference, sources, segments}, truth) {
  const samples = truth.at(-1)[1];
  assert.equal(reference.fps, 25);
  assert.equal(sources[0].frameCount, 185 * 25);
  assert.equal(reference.frameCount, Math.ceil(samples / step));
  const frames = {within:0, outside:0, ambiguous:0, missing:0, inserted:0};
  const tones = [];
  const cuts = [];
  const outsideFrames = [];
  const missingClips = [];
  const unused = new Set(segments.filter(s => s.match));
  const near = (frame, sample) => Math.abs(frame * step - sample) <= step;
  const correct = (s, offset) => s.match && near(s.match.sourceStart - s.start, offset);

  for (let i = 0; i < truth.length; i++) {
    const [a, b, offset] = truth[i];
    if (offset === null) {
      const start = a / step, end = b / step;
      const blank = segments.filter(s => s.status === "missing")
        .reduce((n, s) => n + Math.max(0, Math.min(s.end, end) - Math.max(s.start, start)), 0);
      tones.push({start, end, blank});
      frames.inserted += end - start;
      continue;
    }
    // Count a split as one recovered clip plus extra fragments. A late
    // start alone can miss a cut without creating an extra fragment.
    const clip = [...unused].find(s => s.start * step < b && s.end * step > a && correct(s, offset));
    if (clip) unused.delete(clip);
    else missingClips.push(a / step);
    const incoming = segments.find(s => near(s.start, a) && correct(s, offset));
    const previous = truth[i - 1];
    if (previous && previous[2] !== null) {
      const outgoing = segments.find(s => near(s.end, a) && correct(s, previous[2]));
      cuts.push({frame:a / step, left:outgoing?.end ?? null, right:incoming?.start ?? null});
    }
  }
  for (let f = 0; f < reference.frameCount; f++) {
    const t = Math.min((f + .5) * step, samples - 1);
    const [, , offset] = truth.find(([a, b]) => a <= t && t < b);
    if (offset === null) continue;
    const s = segments.find(s => s.start <= f && f < s.end);
    if (!s.match) frames[s.status]++;
    else if (correct(s, offset)) frames.within++;
    else {
      frames.outside++;
      outsideFrames.push(f);
    }
  }
  assert.equal(Object.values(frames).reduce((a,b) => a+b), reference.frameCount);
  return {frames, outsideFrames, cuts, tones, missingClips, extraStarts:[...unused].map(s => s.start)};
}

const bundle = await build({
  entryPoints:[join(import.meta.dirname, "../../src/audio-worker.ts")],
  platform:"browser", target:"chrome115", format:"iife", bundle:true, write:false, minify:true
});
const input = join(root, "test.html");
await writeFile(input, '<input type="file" multiple>');
const browser = await chromium.launch({channel:"chrome", headless:true});
try {
  const page = await browser.newPage();
  await page.context().setOffline(true);
  await page.goto(pathToFileURL(input).href);
  console.log("Chrome", browser.version());
  const rows = [];
  for (const name of ["zh-analects", "en-oz", "en-raven"]) {
    const dir = join(root, name);
    for (const file of ["random.mp3", "random.wav", "pause.mp3", "ad.mp3"]) {
      const edit = await recover(page, bundle.outputFiles[0].text, dir, file);
      const truth = JSON.parse(await readFile(join(dir, file.split(".")[0] + ".json"), "utf8"));
      const report = score(edit, truth);
      const {frames, cuts, tones, extraStarts, missingClips} = report;
      if (file === "ad.mp3") {
        assert.deepEqual(tones.map(t => [t.start, t.end]), [[0,75], [575,650], [1200,1275]]);
      }
      await writeFile(join(dir, file + ".report.json"), JSON.stringify({edit, ...report}, null, 2));
      rows.push({
        name, file, total:edit.reference.frameCount, ...frames,
        right:cuts.filter(c => c.right !== null).length,
        both:cuts.filter(c => c.left !== null && c.right !== null).length,
        joined:cuts.filter(c => c.left !== null && c.left === c.right).length,
        cuts:cuts.length, extra:extraStarts.length, lost:missingClips.length,
        blanks:tones.map(t => t.blank).join("/")
      });
    }
  }
  console.table(rows);
} finally {
  await browser.close();
}
