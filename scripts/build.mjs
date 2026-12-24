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
  bundle("src/workspace.ts"), bundle("src/worker.ts"), read("src/style.css"), read("src/index.html"),
  read("LICENSE"), read("node_modules/mediabunny/LICENSE"), read("node_modules/fflate/LICENSE"),
]);

const notices = ["SpliceBack", mit, "fflate 0.8.2", fflate,
  "Mediabunny 1.66.8 · Vanilagy\nUnmodified sources under MPL-2.0\nhttps://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz", mpl].join("\n\n");
const version = JSON.parse(await read("package.json")).version;
await mkdir("dist", {recursive: true});

// One copy of the takes and workers per file, regardless of the initial
// pane. Inactive markup stays in an inert template until the first switch.
const [viewerJS, viewerCSS] = await Promise.all([
  bundle("src/comparison-viewer.ts"), read("src/comparison-viewer.css"),
]);
// The downloadable player has no bundled dependencies or access to the project.
const viewer = {js:viewerJS, css:viewerCSS, license:mit};
const [renderWorker, cutPage, cutCss] = await Promise.all([
  bundle("src/cut/render-worker.ts"), read("src/cut/index.html"), read("src/cut/style.css"),
]);
async function buildWorkspace(name, clips, field = false, first = "cut", sound = false, previous = null) {
  const local = !clips.length;
  const find = name === "SpliceBack-Find.html";
  const single = name === "SpliceBack-Split.html";
  const movie = single ? {name:"MOV_0820.mp4",
    data:(await readFile(".cache/find-demo/MOV_0820.mp4")).toString("base64")} : null;
  const unordered = find ? await Promise.all(["0712","0741","0820","0867"].map(async n=>{
    const file="MOV_"+n+".mp4";
    return {name:file,data:(await readFile(".cache/find-demo/"+file)).toString("base64")};
  })) : null;
  const wide = name === "SpliceBack-Wide.html";
  const clock = name === "SpliceBack-Clock.html";
  let credits = field ? await read("docs/camera-credits.txt") : mit;
  if (wide || find || single) credits = await read("docs/wide-credits.txt");
  if (single) credits = "One silent 360p edit derived from the landscape takes below.\n\n"+credits;
  if (find) credits = "Four silent 360p files derived from the landscape takes below.\n\n"+credits;
  if (clock) {
    const record = JSON.parse(await read("scripts/field/sources.json")).clock;
    if (record.license !== "CC0 1.0") throw new Error("Check clock license");
    credits = ["Pendulum clock · silent excerpts, resized and re-encoded",record.creator,
      record.page,record.license,"https://creativecommons.org/publicdomain/zero/1.0/"].join("\n");
  }
  const script = [
    "const WORKER_SOURCE=" + JSON.stringify(worker) + ";",
    "const VIEWER=" + JSON.stringify(viewer) + ";",
    "const RENDER=" + JSON.stringify(renderWorker) + ";",
    "const MEDIA=" + JSON.stringify(clips) + ";",
    "const SINGLE_CLIP=" + JSON.stringify(movie) + ";",
    "const FIND_SET=" + JSON.stringify(unordered) + ";",
    "const TRACKING=" + JSON.stringify(wide ?
      {name:"tracking.mp4", data:(await readFile(".cache/wide-demo/moving/tracking.mp4")).toString("base64")} : null) + ";",
    "const SOUND_DEMO=" + JSON.stringify(sound) + ";",
    "const FIELD=" + JSON.stringify(field) + ";",
    "const SILENT=" + JSON.stringify(previous) + ";",
    "const MEDIA_LICENSE=" + JSON.stringify(credits) + ";",
    app,
  ].join("\n");
  const page = sound ? cutPage.replace('spliceback/cut/">','spliceback/cut/sound/">')
    .replace("Can you add two seconds to a shot after losing the project?", "Can you bring back the sound of a van crossing a bridge?")
    .replace("Use the original takes to change the cut. Try it on a ten-second road trip, right in your browser.",
      "Bring back two missing horn taps and save your new cut as an MP4 or a Shotcut project.")
    : field ? cutPage.replace('spliceback/cut/">','spliceback/cut/camera/">')
    .replace("recut/lighthouse.jpg","restore/geese-render.png")
    .replace("ten-second road trip","ten-second live-action edit") : cutPage;
  const info = field || wide || clock || find || single ? credits + "\n" + notices : notices;
  function prepare(source, styles) {
    return source.replace("<!--VERSION-->", () => single ? version+" · Split" : find ? version+" · Find" : local ? version+" · Local" : wide ? version+" · Wide" : clock ? version+" + join preview" : version)
      .replace("/*CSS*/", () => styles)
      .replace("<!--LICENSES-->", () => info.replaceAll("&","&amp;").replaceAll("<","&lt;"));
  }
  const full = prepare(single ? template
    .replace("SpliceBack · Recover a video timeline","Turn one video into editable shots · SpliceBack")
    .replace("Recover an editable video timeline from a finished export and the original footage. Runs entirely in your browser.",
      "Find hard cuts in one video. Review the frames on either side and download an editable Shotcut project. Runs locally.")
    .replace("SpliceBack-Local.html","SpliceBack-Split.html")
    .replace("<style>", `<meta property="og:type" content="website">
<meta property="og:url" content="https://spikeyang1030-maker.github.io/spliceback/split/">
<meta property="og:title" content="One video. Four editable shots. · SpliceBack">
<meta property="og:description" content="See how a finished MP4 becomes a Shotcut timeline. Check both sides of a cut and try your own video locally.">
<meta property="og:image" content="https://spikeyang1030-maker.github.io/spliceback/split/preview.jpg">
<meta property="og:image:alt" content="A recovered cut between the Shanghai skyline and a family of geese at frame 55.">
<meta name="twitter:card" content="summary_large_image">
<style>`)
    : find ? template
    .replace("SpliceBack · Recover a video timeline","Which file is the edit? · SpliceBack")
    .replace("Recover an editable video timeline from a finished export and the original footage. Runs entirely in your browser.",
      "Four unlabeled videos. Find the finished movie and rebuild its timeline in your browser.")
    .replace("SpliceBack-Local.html","SpliceBack-Find.html")
    : local ? template
    .replace("SpliceBack · Recover a video timeline","SpliceBack · Open your footage")
    : wide ? template
    .replace("SpliceBack · Recover a video timeline","Recover a landscape cut from a vertical edit · SpliceBack")
    .replace("<style>", `<meta property="og:type" content="website">
<meta property="og:url" content="https://spikeyang1030-maker.github.io/spliceback/wide/">
<meta property="og:title" content="What’s outside the vertical cut? · SpliceBack">
<meta property="og:description" content="Find four shots in the original camera files and rebuild a landscape MP4 in your browser.">
<meta property="og:image" content="https://spikeyang1030-maker.github.io/spliceback/wide/preview.jpg">
<meta property="og:image:alt" content="A portrait crop and the wide recording with a second goose visible outside the crop.">
<meta name="twitter:card" content="summary_large_image">
<style>`)
    .replace("Recover an editable video timeline from a finished export and the original footage. Runs entirely in your browser.",
      "Trace four vertical shots to the original landscape recordings. Rebuild the wide cut and save an MP4, locally in your browser.")
    : clock ? template
    .replace("SpliceBack · Recover a video timeline","Did the clock skip a frame? · SpliceBack")
    .replace("Recover an editable video timeline from a finished export and the original footage. Runs entirely in your browser.",
      "Inspect an apparent cut frame by frame. Link the original shot, extend it and save a new MP4. An offline editing exercise.")
    : template,css);
  const saveDialog = full.match(/<dialog id="saved">[\s\S]*?<\/dialog>/)?.[0];
  if (!saveDialog) throw new Error("Missing project dialog");
  const trim = prepare(page,cutCss).replace("<!--SAVE-->", () => saveDialog);
  const [home,other] = first === "cut" ? [trim,full] : [full,trim];
  const style = other.match(/<style>[\s\S]*?<\/style>/)?.[0];
  const body = other.match(/<body[^>]*>([\s\S]*?)<script>/)?.[1];
  if (!style || !body) throw new Error("Missing workspace markup");
  const html = home.replace("<body",'<body data-pane="'+first+'"')
    .replace("<script>", () => '<template id="otherPane">'+style+body+'</template><script>')
    .replace("/*APP*/", () => script.replace(/<\/script/gi, "<\\/script"));
  await writeFile("dist/"+name,html);
  if (name === "SpliceBack.html") await writeFile("dist/index.html",html);
  console.log("Built "+name+" ("+(Buffer.byteLength(html)/1048576).toFixed(2)+" MiB)");
}

// The standalone edition can be built from source without any sample media.
await buildWorkspace("SpliceBack-Local.html", [], false, "review");
const fixed = {level: 0, mtime: new Date(2026, 0, 1)};
await writeFile("dist/SpliceBack-Local.zip", zipSync({
  "SpliceBack-Local.html": await readFile("dist/SpliceBack-Local.html"),
  "README.txt": await readFile("docs/local.txt"),
  "LICENSE.txt": Buffer.from(notices),
}, {...fixed, level: 6}));
if (process.argv.includes("--find")) {
  await buildWorkspace("SpliceBack-Find.html",[],false,"review");
  await buildWorkspace("SpliceBack-Split.html",[],false,"review");
}
if (process.argv.includes("--local-only")) process.exit(0);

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
const zip = zipSync({...Object.fromEntries(files), "LICENSE.txt": Buffer.from(mit)}, fixed);
await writeFile("dist/SpliceBack-demo.zip", zip);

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

await buildWorkspace("SpliceBack.html",demo,false,"review",false,previous);
await buildWorkspace("SpliceBack-Cut.html",demo,false,"cut",false,previous);
if(process.argv.includes("--field")) {
  const names=["crossing.mp4","geese.mp4","skyline.mp4","takeoff.mp4"];
  const clips=await Promise.all(names.map(async name=>({
    name,data:(await readFile(".cache/cut-real/"+name)).toString("base64")
  })));
  await buildWorkspace("SpliceBack-Camera.html",clips,true);
}

if(process.argv.includes("--sound")) {
  const clips=await Promise.all(names.map(async name=>({
    name,data:(await readFile(".cache/road-sound/"+name)).toString("base64")
  })));
  await buildWorkspace("SpliceBack-Sound.html",clips,false,"cut",true);
}

if(process.argv.includes("--clock")) {
  const clips=await Promise.all(["finished.mp4","clock.mp4"].map(async name=>({
    name,data:(await readFile(".cache/join-test/"+name)).toString("base64")
  })));
  await buildWorkspace("SpliceBack-Clock.html",clips,false,"review");
}

if(process.argv.includes("--wide")) {
  const clips=await Promise.all(["offset.mp4","geese.mp4","skyline.mp4","station.mp4"].map(async (name,i)=>({
    name,data:(await readFile(".cache/wide-demo/"+(i?"takes/":"")+name)).toString("base64")
  })));
  await buildWorkspace("SpliceBack-Wide.html",clips,false,"review");
}
