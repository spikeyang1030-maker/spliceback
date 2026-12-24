import assert from "node:assert/strict";
import test from "node:test";
import type { Edit } from "../src/core/types.ts";
import { renderMovie, renderRoughCut } from "../src/render.ts";

// These checks run before the browser decodes any media.
const files = ["edit.mp4", "take.mp4"].map(name => new File([], name));
const progress = () => assert.fail("Unexpected encoder start");
const signal = new AbortController().signal;

function partial(status: "missing" | "ambiguous" | "kept" = "ambiguous"): Edit {
  const take = {sourceId:"s", sourceStart:12, score:.99};
  return {
    portrait:true,
    reference:{id:"r", name:files[0].name, fps:24, frameCount:24, width:360, height:640},
    sources:[{id:"s", name:files[1].name, fps:24, frameCount:48, width:1280, height:720}],
    segments:[
      {start:0, end:8, status, match:null, alternatives:status === "missing" ? [] : [take]},
      {start:8, end:24, status:"matched", match:take, alternatives:[]},
    ],
  };
}

test("ordinary rendering still refuses every unlinked shot, with or without take sound", async () => {
  for (const status of ["missing", "ambiguous", "kept"] as const) {
    for (const sound of [false, true]) {
      await assert.rejects(renderMovie(partial(status), files.slice(1), progress, signal, sound), /RENDER_MATCH/);
    }
  }
});

test("rough rendering requires a partial portrait edit and the reference file first", async () => {
  const edit = partial();
  await assert.rejects(renderRoughCut(edit, files.slice(1), progress, signal), /RENDER_SOURCE/);
  await assert.rejects(renderRoughCut(edit, files.slice().reverse(), progress, signal), /RENDER_SOURCE/);
  const full = partial();
  full.segments[0] = {...full.segments[0], status:"matched", match:full.segments[1].match};
  await assert.rejects(renderRoughCut(full, files, progress, signal), /RENDER_MATCH/);
  delete edit.portrait;
  await assert.rejects(renderRoughCut(edit, files, progress, signal), /RENDER_MATCH/);
});

test("rough rendering validates linked ranges, enforces output limits and honors cancellation", async () => {
  const invalid = partial();
  invalid.segments[1].match!.sourceStart = 33;
  await assert.rejects(renderRoughCut(invalid, files, progress, signal), /RENDER_SOURCE/);
  const large = partial();
  Object.assign(large.sources[0], {width:3840, height:2160});
  await assert.rejects(renderRoughCut(large, files, progress, signal), /RENDER_SIZE/);
  const fast = partial();
  fast.reference.fps = fast.sources[0].fps = 120;
  await assert.rejects(renderRoughCut(fast, files, progress, signal), /RENDER_LIMIT/);
  const aborted = AbortSignal.abort(new Error("Cancelled"));
  await assert.rejects(renderRoughCut(partial(), files, progress, aborted), /Cancelled/);
});
