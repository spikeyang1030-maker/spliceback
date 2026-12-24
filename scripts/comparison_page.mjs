// Wrap a trusted SpliceBack demo export for the public site. Never include
// the site's links or instructions inside a user's comparison download.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const source = await readFile(process.argv[2] || ".cache/comparison/edit.html", "utf8");
const timing = JSON.parse(source.match(/id="timing">([^<]+)<\/script>/)[1]);
assert.deepEqual(timing.cuts, [0,55,118,185]);
assert.equal(timing.offsets.length, 240);
assert.equal(timing.fps, 24);
const slot = '<main id="app"></main>';
assert.ok(source.includes(slot) && source.includes("</body>"));
const template = await readFile("docs/compare/page.html","utf8");
const styles = await readFile("docs/compare/page.css","utf8");
const start = await readFile("docs/compare/start.js","utf8");
assert.ok(template.includes(slot));
const page = source
  .replace("</head>", () => `
<meta name="description" content="Drag across a vertical edit to see the original shot. Download the interactive comparison as one offline HTML file made in SpliceBack.">
<meta property="og:title" content="Find the second goose · SpliceBack">
<meta property="og:image" content="https://spikeyang1030-maker.github.io/spliceback/wide/preview.jpg">
<meta property="og:url" content="https://spikeyang1030-maker.github.io/spliceback/compare/">
<style>${styles}</style></head>`)
  .replace(slot, () => template)
  .replace("</body>", () => `<script>${start}</script></body>`);
await mkdir("dist/compare",{recursive:true});
await writeFile("dist/compare/SpliceBack-comparison.html",source);
await writeFile("dist/compare/index.html",page);
