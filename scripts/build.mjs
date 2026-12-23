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
const script = [
  "const WORKER_SOURCE=" + JSON.stringify(worker) + ";",
  "const DEMO=" + JSON.stringify(demo) + ";",
  app,
].join("\n");
const notices = ["SpliceBack", mit, "fflate 0.8.2", fflate,
  "Mediabunny 1.66.8 · Vanilagy\nUnmodified sources under MPL-2.0\nhttps://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz", mpl].join("\n\n");
const html = template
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
