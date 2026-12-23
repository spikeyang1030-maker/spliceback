import { readFile, mkdir, writeFile } from "node:fs/promises";
import { build } from "esbuild";
import { zipSync } from "fflate";

const read = path => readFile(path, "utf8");
async function bundle(file) {
  const result = await build({
    entryPoints: [file], platform: "browser", target: "chrome115", format: "iife",
    bundle: true, write: false, minify: true, legalComments: "inline",
  });
  return result.outputFiles[0].text;
}

const [app, worker, css, template, mit, mpl, fflate] = await Promise.all([
  bundle("src/app.ts"), bundle("src/worker.ts"), read("src/style.css"), read("src/index.html"),
  read("LICENSE"), read("node_modules/mediabunny/LICENSE"), read("node_modules/fflate/LICENSE"),
]);

// The demo travels with the app. Never include the ground-truth cut list.
const names = ["reference.mp4", "mesa.mp4", "alpine.mp4", "moonrise.mp4"];
const files = await Promise.all(names.map(async name => [name, await readFile("demo/" + name)]));
const demo = files.map(([name, data]) => ({name, data: data.toString("base64")}));
// Saved sample reviews check the original media fingerprint. The 0.2
// reference was silent. Reuse its unchanged H.264 bytes when available,
// falling back to the entire legacy file after a custom demo rebuild.
const legacy = await readFile("demo/legacy/reference.mp4");
const start = legacy.indexOf("mdat") + 4;
const offset = start >= 4 ? files[0][1].indexOf(legacy.subarray(start)) : -1;
const previous = {
  size: legacy.length,
  prefix: legacy.subarray(0, offset < 0 ? legacy.length : start).toString("base64"),
  offset: Math.max(0, offset),
};
const script = [
  "const WORKER_SOURCE=" + JSON.stringify(worker) + ";",
  "const DEMO=" + JSON.stringify(demo) + ";",
  "const SILENT=" + JSON.stringify(previous) + ";",
  app,
].join("\n");
const notices = ["SpliceBack", mit, "fflate 0.8.2", fflate,
  "Mediabunny 1.66.8 · Vanilagy\nUnmodified sources under MPL-2.0\nhttps://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz", mpl].join("\n\n");
const version = JSON.parse(await read("package.json")).version;
const html = template
  .replace("<!--VERSION-->", () => version)
  .replace("/*CSS*/", () => css)
  .replace("<!--LICENSES-->", () => notices.replaceAll("&", "&amp;").replaceAll("<", "&lt;"))
  .replace("/*APP*/", () => script.replace(/<\/script/gi, "<\\/script"));

await mkdir("dist", {recursive: true});
const fixed = {level: 0, mtime: new Date(2026, 0, 1)};
const zip = zipSync({...Object.fromEntries(files), "LICENSE.txt": Buffer.from(mit)}, fixed);
await Promise.all([
  writeFile("dist/SpliceBack.html", html),
  writeFile("dist/index.html", html),
  writeFile("dist/SpliceBack-demo.zip", zip),
]);
console.log("Built self-contained app (" + (Buffer.byteLength(html)/1048576).toFixed(2) + " MiB)");

const [audioApp, audioWorker, audioPage, audioCSS, mp3] = await Promise.all([
  bundle("src/conform/app.ts"), bundle("src/audio-worker.ts"), read("src/conform/index.html"),
  read("src/conform/style.css"), readFile("demo/last-light.mp3"),
]);
const media = [demo[0], {name:"last-light.mp3", data:mp3.toString("base64")}];
const audioScript = [
  "const AUDIO_WORKER=" + JSON.stringify(audioWorker) + ";",
  "const EXAMPLE=" + JSON.stringify(media) + ";",
  "const MEDIA_LICENSE=" + JSON.stringify(mit) + ";",
  audioApp,
].join("\n");
const audio = audioPage.replace("/*CSS*/",()=>audioCSS)
  .replace("<!--LICENSES-->",()=>notices.replaceAll("&","&amp;").replaceAll("<","&lt;"))
  .replace("/*APP*/",()=>audioScript.replace(/<\/script/gi,"<\\/script"));
await writeFile("dist/SpliceBack-Audio.html",audio);
console.log("Built audio workspace (" + (Buffer.byteLength(audio)/1048576).toFixed(2) + " MiB)");

// Cut preview. Reuse the same recovery worker. Only source media and the
// finished export travel with the page, never the expected edit.
const [cutApp, renderWorker, cutPage, cutCss] = await Promise.all([
  bundle("src/cut/app.ts"), bundle("src/cut/render-worker.ts"),
  read("src/cut/index.html"), read("src/cut/style.css"),
]);
async function buildCut(name, clips, field = false) {
  const credits = field ? await read("docs/camera-credits.txt") : mit;
  const script = [
    "const DETECT=" + JSON.stringify(worker) + ";",
    "const RENDER=" + JSON.stringify(renderWorker) + ";",
    "const MEDIA=" + JSON.stringify(clips) + ";",
    "const FIELD=" + JSON.stringify(field) + ";",
    "const MEDIA_LICENSE=" + JSON.stringify(credits) + ";",
    cutApp,
  ].join("\n");
  const page = field ? cutPage.replace("spliceback/cut/\">","spliceback/cut/camera/\">")
    .replace("recut/lighthouse.jpg","restore/geese-render.png")
    .replace("ten-second road trip","ten-second live-action edit") : cutPage;
  const info = field ? credits + "\n" + notices : notices;
  const cut = page.replace("/*CSS*/",()=>cutCss)
    .replace("<!--LICENSES-->",()=>info.replaceAll("&","&amp;").replaceAll("<","&lt;"))
    .replace("/*APP*/",()=>script.replace(/<\/script/gi,"<\\/script"));
  await writeFile("dist/"+name,cut);
  console.log("Built "+name+" ("+(Buffer.byteLength(cut)/1048576).toFixed(2)+" MiB)");
}
await buildCut("SpliceBack-Cut.html",demo);
if(process.argv.includes("--field")) {
  const names=["crossing.mp4","geese.mp4","skyline.mp4","takeoff.mp4"];
  const clips=await Promise.all(names.map(async name=>({
    name,data:(await readFile(".cache/cut-real/"+name)).toString("base64")
  })));
  await buildCut("SpliceBack-Camera.html",clips,true);
}
