import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BufferTarget, CustomVideoDecoder, EncodedPacket, EncodedVideoPacketSource,
  Mp4OutputFormat, Output, registerDecoder, VideoSample, type Rotation,
} from "mediabunny";
import { motionIssue, searchMotion } from "../src/core/motion-search.ts";
import type { Clip, Edit, Segment } from "../src/core/types.ts";
import { motionGrid } from "../src/core/motion-grid.ts";
import { movingFrames } from "../src/read-motion.ts";

const sourceId = "take-A", start = 9, length = 35;
const hint = {sourceId, sourceStart: start, score: .94};
const shot: Segment = {start: 0, end: length, status: "ambiguous", match: null, alternatives: [hint]};
const source = {id: sourceId, name: "original.mp4", frameCount: 80, width: 1280, height: 720, fps: 24};
const reference = {id: "ref", name: "finished.mp4", frameCount: length, width: 360, height: 640, fps: 24};
const edit: Edit = {portrait: true, reference, sources: [source], segments: [shot]};

function image(width: number, value: (x: number, y: number) => number) {
  const frame = new Uint8Array(width * 18);
  for (let y = 0; y < 18; y++) {
    for (let x = 0; x < width; x++) frame[y*width+x] = value(x, y);
  }
  return frame;
}

function texture(x: number, y: number, t: number) {
  return Math.round(112 + 35 * Math.sin(x/7 + y + t*.39) + 29 * Math.cos(t*.19 - y/2 + x/15)
    + 9 * Math.sin(t*.7 + x*.02 + y));
}

const frames = Array.from({length: source.frameCount}, (_, t) => image(1280, (x,y) => texture(x,y,t)));
const takes = new Map([[sourceId, frames]]);
const left = (i: number) => 100 + 4*i;
function crop(src: Uint8Array[], xAt = left, time = (i: number) => start + i) {
  return Array.from({length}, (_, i) => image(404, (x,y) => src[time(i)][y*1280+xAt(i)+x]));
}
const ref = crop(frames);
const expected = ref.map((_, i) => ({sourceId, sourceStart: start + i, x: left(i)}));
const none = Array(length).fill(null);

test("short fragments vote together by source ID and time offset across missing frames", () => {
  const other = {...hint, sourceStart: 0};
  const segments: Segment[] = [
    {...shot, end: 7, status: "matched", match: hint, alternatives: [other]},
    {...shot, start: 7, end: 16, alternatives: [{...hint, sourceStart: start + 7}, other]},
    {...shot, start: 16, status: "missing", alternatives: []},
  ];
  const progress: number[] = [];
  assert.deepEqual(searchMotion(ref, takes, segments, p => progress.push(p)), expected);
  assert.equal(progress[0], 0);
  assert.equal(progress.at(-1), 1);
  assert.ok(progress.every((p,i) => !i || p >= progress[i-1]));
  assert.deepEqual(searchMotion(ref.slice(0,15), takes, [{...shot, end: 15}]), none.slice(0,15));
});

test("the path can touch both horizontal edges and visit odd pixel positions", () => {
  // Give the repeating horizontal pattern a brightness ramp so each tile is distinct.
  const ramp = frames.map(frame => frame.map((v, i) => v + Math.round(36 * (i%1280) / 1280)));
  const xAt = (i: number) => Math.round(i * 876 / (length - 1));
  const result = searchMotion(crop(ramp, xAt), new Map([[sourceId, ramp]]), [shot]);
  assert.deepEqual(result, expected.map((p,i) => ({...p, x: xAt(i)})));
});

test("an abrupt crop jump cannot borrow timing evidence from the preceding shot", () => {
  const seam = 24;
  const path = (i:number) => left(i) + (i >= seam ? 320 : 0);
  const result = searchMotion(crop(frames,path), takes, [shot]);
  // The short tail needs its own timing evidence even when the background matches.
  assert.deepEqual(result.slice(0,seam), expected.slice(0,seam));
  assert.deepEqual(result.slice(seam), none.slice(seam));
});

test("kept frames, manual choices and confirmed paths neither vote nor receive picks", () => {
  for (const locked of [
    {...shot, status: "kept" as const},
    {...shot, status: "matched" as const, match: {...hint, manual: true, score: 0}},
    {...shot, alternatives: [{...hint, cropPath: expected.map(p => p.x)}]},
  ]) {
    assert.deepEqual(searchMotion(ref, takes, [{...locked, end: 20},
      {...shot, start: 20, alternatives: [{...hint, sourceStart: start + 20}]}]), none);
    assert.deepEqual(searchMotion(ref, takes, [{...shot, end: 16}, {...locked, start: 16}]),
      [...expected.slice(0,16), ...none.slice(16)]);
  }
});

test("still images, horizontal pans, loops and a missing original cannot prove timing", () => {
  const pan = frames.map((_,i) => image(1280, (x,y) => texture(x + 2*i,y,0)));
  const flat = frames.map(() => new Uint8Array(1280 * 18).fill(128));
  const still = frames.map(() => frames[0]);
  const loop = frames.map((_,i) => frames[i % 20]);
  function check(src: Uint8Array[], seed: number) {
    const segments = [{...shot, alternatives: [{...hint, sourceStart: seed}]}];
    assert.deepEqual(searchMotion(crop(src), new Map([[sourceId, src]]), segments), none);
  }
  check(flat, start);
  check(still, start);
  check(pan, start + 2);
  check(loop, start + 20);
  assert.deepEqual(searchMotion(ref, new Map([[sourceId, pan]]), [shot]), none);
});

test("unseeded exact, noisy and time-shifted copies veto the winning source", () => {
  const noisy = frames.map(frame => frame.map((v,j) => v + (j % 37 === 0 ? 1 : 0)));
  for (const copy of [frames, noisy, [frames[0], frames[0], ...frames]]) {
    const competing = new Map(takes).set("take-B", copy);
    assert.deepEqual(searchMotion(ref, competing, [shot]), none);
  }
});

test("a pan with no fixed-crop hints can establish its own timing", () => {
  const gap: Segment = {...shot, status:"missing", alternatives:[]};
  assert.deepEqual(searchMotion(ref, takes, [gap]), expected);
  assert.deepEqual(searchMotion(ref, takes, [{...gap, end:13}, {...gap,start:13}]), expected);
  const locked = {...gap,start:12,end:18,status:"kept" as const};
  assert.deepEqual(searchMotion(ref,takes,[{...gap,end:12},locked,{...gap,start:18}]), none);
  assert.deepEqual(searchMotion(ref,new Map(takes).set("B",frames),[gap]), none);
});

test("a fast camera pan cannot hide a missing frame near either cut", () => {
  const pan = frames.map((_,t) => image(1280, (x,y) => texture(x + 12*t, y, .1*t)));
  const gap: Segment = {...shot, status:"missing", alternatives:[]};
  for (const drop of [1, length-1]) {
    const view = crop(pan, left, i => start+i+Number(i>=drop));
    assert.deepEqual(searchMotion(view, new Map([[sourceId,pan]]), [gap]), none);
  }
});

test("the unresolved part of a pan must establish its own timing after a linked shot", () => {
  const pan = frames.slice(0,45).map((_,t) => image(1280, (x,y) => texture(x + 12*t, y, Math.min(t,25))));
  const view = crop(pan, left, i => start+i+Number(i>=16));
  const previous: Segment = {...shot, end:16, status:"matched", match:{...hint,cropX:left(0)}};
  const gap: Segment = {...shot, start:16, status:"missing", alternatives:[]};
  const result = searchMotion(view, new Map([[sourceId,pan]]), [previous,gap]);
  assert.deepEqual(result.slice(16), none.slice(16));
});

test("repeated patterns require a unique position, including between coarse samples", () => {
  const gap: Segment = {...shot, status:"missing", alternatives:[]};
  const repeated = frames.map((_,t) => image(1280, (x,y) => texture(x%400, y, t)));
  assert.deepEqual(searchMotion(crop(repeated), new Map([[sourceId,repeated]]), [gap]), none);
  const tiled = frames.map((_,t) => image(1280, (x,y) => texture(x%202, y, t) + Math.floor(x/202)));
  const at = (i:number) => 502 + i*10;
  assert.deepEqual(searchMotion(crop(tiled,at), new Map([[sourceId,tiled]]), [gap]),
    expected.map((p,i) => ({...p, x:at(i)})));
});

test("a competing recording can have different horizontal offsets or occur later in one file", () => {
  const originals = frames.slice(start, start+length);
  const noisy = frames.map(f=>f.map((v,i)=>v+Number(i%37===0)));
  const pad = Array(10).fill(frames[0]);
  for (const shift of [(i:number)=>i*2+40,()=>1,()=>120]) {
    const shifted = originals.map((f,i)=>image(1280,(x,y)=>f[1280*y+(1280+x-shift(i))%1280]));
    const copies = new Map([[sourceId,noisy],["other",[...pad,...shifted,...pad]]]);
    assert.deepEqual(searchMotion(ref,copies,[shot]), none);
    assert.deepEqual(searchMotion(ref,new Map([...copies].reverse()),[shot]), none);
    assert.deepEqual(searchMotion(ref,new Map([[sourceId,[...noisy,...shifted]]]),[shot]), none);
  }
});

test("a second exact crop between coarse probe columns blocks a timing claim", () => {
  const gap: Segment = {...shot,status:"missing",alternatives:[]};
  for (const delta of [2,50]) {
    const copy = frames.map(f=>image(1280,(x,y)=>x+delta<1280 ? f[y*1280+x+delta] : 16));
    const noisy = copy.map(frame=>frame.map((v,j)=>v+Number(j%37===0)));
    assert.deepEqual(searchMotion(ref,new Map(takes).set("other",noisy),[gap]),none);
    const pair = new Map(takes).set("other",copy);
    for (const candidates of [pair,new Map([...pair].reverse()),new Map([[sourceId,[...frames,...copy]]])]) {
      assert.deepEqual(searchMotion(ref,candidates,[gap]),none);
    }
    // The wrong shot can share a few frames without explaining the entire run.
    const partial = copy.map((f,i)=>i>=start+8 && i<start+20 ? frames[0] : f);
    assert.deepEqual(searchMotion(ref,new Map(takes).set("other",partial),[gap]),expected);
  }
});

test("contrasting borders do not exhaust the search for another source", () => {
  const bordered = frames.map(f=>image(1280,(x,y)=>y===0 ? 0 : y===17 ? 255 : f[y*1280+x]));
  assert.deepEqual(searchMotion(crop(bordered),new Map([[sourceId,bordered]]),[shot]),expected);
});

test("a fixed high-contrast title cannot mask changing content in a longer take", () => {
  const title = frames.map(f=>image(1280,(x,y)=>y ? f[y*1280+x] : 255*((x>>3)&1)));
  const other = Array.from({length:600},(_,i)=>title[start+length+i%36]);
  const gap: Segment = {...shot,status:"missing",alternatives:[]};
  assert.deepEqual(searchMotion(crop(title),new Map([[sourceId,title],["other",other]]),[gap]),expected);
});

test("an exact copy outside the four best fixed-path candidates still vetoes a suggestion", () => {
  const originals = frames.slice(start, start+length);
  const decoy = originals.slice();
  decoy[1] = frames[0];
  const copies = [...decoy,...decoy,...decoy,...decoy,...originals];
  assert.deepEqual(searchMotion(ref,new Map(takes).set("other",copies),[shot]), none);
});

test("a competing copy of just an unresolved tail can veto that offer", () => {
  const previous: Segment = {...shot, end:16, status:"matched", match:{...hint,cropX:left(0)}};
  const gap: Segment = {...shot, start:16, status:"missing", alternatives:[]};
  const other = frames.slice(start+16,start+length);
  const picks = searchMotion(ref, new Map(takes).set("other",other), [previous,gap]);
  assert.deepEqual(picks, [...expected.slice(0,16),...none.slice(16)]);
});

test("equally supported copies do not win by iteration order", () => {
  const competing = new Map(takes).set("take-B", frames);
  const segments = [{...shot, end: 16}, {...shot, start: 16,
    alternatives: [{...hint, sourceId: "take-B", sourceStart: start + 16}]}];
  assert.deepEqual(searchMotion(ref, competing, segments), none);
});

test("a single skipped frame anywhere in a moving cut never yields a mistimed pick", () => {
  const shifted = crop(frames, left, i => start + i + 1);
  for (let drop = 1; drop < length; drop++) {
    const result = searchMotion([...ref.slice(0, drop), ...shifted.slice(drop)], takes, [shot]);
    if (drop === 17) assert.deepEqual(result, none);
    result.forEach((pick, i) => {
      if (pick) assert.deepEqual(pick, {...expected[i], sourceStart: start + i + Number(i >= drop)}, "drop at " + drop);
    });
  }
});

test("the reference cap and 48 MiB budget include all takes and all reference summaries", () => {
  const max = Math.floor((48*1024*1024 - 720*404*18) / (1280*18));
  const atLimit = {...edit, reference: {...reference, frameCount: 720}, sources: [{...source, frameCount: max}]};
  assert.equal(motionIssue(atLimit), null);
  assert.equal(motionIssue({...atLimit, sources: [...atLimit.sources, {...source, id: "B"}]}), "MOTION_LIMIT");
  assert.equal(motionIssue({...edit, reference: {...reference, frameCount: 721}}), "MOTION_LIMIT");
  assert.equal(motionIssue({...edit, portrait: undefined}), "MOTION_FORMAT");
  assert.equal(motionIssue({...edit, sources: [{...source, fps: 24*1000/1001}]}), "MOTION_FORMAT");
  assert.equal(motionIssue({...edit, sources: [{...source, width: 4096, height: 2304}]}), "MOTION_FORMAT");
  assert.equal(motionIssue({...edit, reference: {...reference, width: 720, height: 1282}}), "MOTION_FORMAT");
});

const hdTake = {...source, width: 1920, height: 1080, fps: 30};
const hdRef = {...reference, width: 1080, height: 1920, fps: 30};
const hdEdit: Edit = {...edit, reference: hdRef, sources: [hdTake]};

test("a 30 fps edit has 900 frames in 30 seconds and uses the same summary budget", () => {
  const check = (seconds: number, frames: number) => motionIssue({...hdEdit,
    reference: {...hdRef, frameCount: seconds * 30}, sources: [{...hdTake, frameCount: frames}]});
  assert.equal(check(30, 1900), null);
  assert.equal(check(30, 1901), "MOTION_LIMIT");
  assert.equal(motionIssue({...hdEdit, reference: {...hdRef, frameCount: 901}}), "MOTION_LIMIT");
  assert.equal(motionIssue({...hdEdit, sources: [hdTake, {...source, id: "B", fps: 30}]}), "MOTION_FORMAT");
  assert.equal(motionIssue({...hdEdit, sources: [{...hdTake, fps: 24}]}), "MOTION_FORMAT");
});

test("moving crops keep the exact shared rate and stop at 30 seconds", () => {
  const check = (fps:number, frameCount:number, takeRate = fps) => motionIssue({...hdEdit,
    reference: {...hdRef, fps, frameCount}, sources: [{...hdTake, fps:takeRate, frameCount}]});
  for (const [fps, count] of [[24000/1001,719], [24,720], [25,750], [30000/1001,899], [30,900]]) {
    assert.equal(check(fps,count), null);
    assert.equal(check(fps,count+1), "MOTION_LIMIT");
  }
  assert.equal(check(24000/1001,96,24), "MOTION_FORMAT");
  assert.equal(check(30,96,30000/1001), "MOTION_FORMAT");
  for (const fps of [23.976, 29.97, 50, 60000/1001, 60])
    assert.equal(check(fps,96), "MOTION_FORMAT");
});

test("the reader rejects mismatched file order, damaged edits and unsupported media", async () => {
  const original = new File(["invalid"], source.name);
  const finished = new File(["invalid"], reference.name);
  const read = (e: Edit, files: File[]) => movingFrames(e, finished, files, () => {});
  await assert.rejects(read(edit, []), /^Error: DATA$/);
  await assert.rejects(read(edit, [finished]), /^Error: DATA$/);
  await assert.rejects(read({...edit, segments: []}, [original]), /^Error: DATA$/);
  await assert.rejects(read({...edit, sources: [{...source, frameCount: 3000}]}, [original]), /^Error: MOTION_LIMIT$/);
  await assert.rejects(read(edit, [original]), /^Error: MOTION_FORMAT$/);
});

// Exercise real MP4 sample tables in Node, substituting deterministic YUV
// frames for WebCodecs. The reference is limited-range and the take full-range.
class TestDecoder extends CustomVideoDecoder {
  static supports(codec: string) { return codec === "vp9"; }
  init() {}
  close() {}
  flush() {}
  decode(packet: EncodedPacket) {
    const codedWidth = this.config.codedWidth!, codedHeight = this.config.codedHeight!;
    const turns = packet.data[7];
    const width = turns % 2 ? codedHeight : codedWidth, height = turns % 2 ? codedWidth : codedHeight;
    const portrait = width < height, i = packet.data[4], bad = !!packet.data[5];
    const bytes = new Uint8Array(width * height * (bad ? 4 : 1.5));
    const rows = portrait ? (width === 360 ? ref[i] : edge[i]) : frames[i];
    const native = !!packet.data[6];
    const columns = native ? (portrait ? 606 : 1920) : portrait ? 404 : 1280;
    for (let row = 0; row < 18; row++) {
      const scan = new Uint8Array(width);
      for (let x = 0; x < width; x++) {
        const column = Math.floor((x + .5) * columns / width);
        const value = native ? texture(column + (portrait ? 1314-5*i : 0), row, i + (portrait ? start : 0)) :
          rows[row * columns + column];
        scan[x] = portrait ? Math.round(16 + value * 219 / 255) : value;
      }
      const stop = Math.round((row+1) * height / 18);
      for (let y = Math.round(row * height / 18); y < stop; y++) bytes.set(scan, y * width);
    }
    // Store the upright fixture sideways. The MP4 track carries the
    // corresponding clockwise display rotation.
    let coded = bytes;
    for (let turn = 0, w = width, h = height; turn < turns; turn++, [w,h] = [h,w]) {
      const next = new Uint8Array(coded.length);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) next[(w-1-x)*h+y] = coded[y*w+x];
      }
      coded = next;
    }
    this.onSample(new VideoSample(coded, {
      codedWidth, codedHeight, format: bad ? "RGBA" : portrait ? "I420" : "NV12",
      colorSpace: {fullRange: !portrait}, timestamp: packet.timestamp, duration: packet.duration,
    }));
  }
}
registerDecoder(TestDecoder);

async function movie({width, height, frameCount, fps, name}: Clip, bad = false, native = false, rotation:Rotation = 0) {
  const target = new BufferTarget();
  const output = new Output({format: new Mp4OutputFormat(), target});
  const track = new EncodedVideoPacketSource("vp9");
  output.addVideoTrack(track, {rotation});
  await output.start();
  if (rotation % 180) [width, height] = [height, width];
  const decoderConfig = {codec: "vp09.00.31.08", codedWidth: width, codedHeight: height};
  for (let i = 0; i < frameCount; i++) {
    const data = Uint8Array.of(0x82, 0x49, 0x83, 0x42, i, Number(bad), Number(native), rotation/90);
    await track.add(new EncodedPacket(data, "key", i / fps, 1 / fps), {decoderConfig});
  }
  await output.finalize();
  return new File([target.buffer!], name);
}

test("read both YUV layouts, normalize luma and verify the actual MP4 time grid and frame count", async () => {
  const original = await movie(source);
  const read = (file: File) => movingFrames(edit, file, [original], () => {});
  assert.deepEqual(await read(await movie(reference)), expected);
  await assert.rejects(read(await movie({...reference, fps: 30})), /^Error: MOTION_FORMAT$/);
  await assert.rejects(read(await movie({...reference, frameCount: length - 1})), /^Error: DATA$/);
  await assert.rejects(read(await movie(reference, true)), /^Error: MOTION_FORMAT$/);
});

test("quarter turns in MP4 metadata preserve the displayed crop and frame numbers", async () => {
  const upright = await movie(source);
  for (const angle of [90, 180, 270] as const) {
    const file = await movie(reference, false, false, angle);
    assert.deepEqual(await movingFrames(edit, file, [upright], () => {}), expected);
  }
  const original = await movie(source, false, false, 90);
  const cut = await movie(reference, false, false, 270);
  assert.deepEqual(await movingFrames(edit, cut, [original], () => {}), expected);
});

const edge = crop(frames, i => 876 - 3*i);
test("a 1280-wide texture upsampled to HD stays within half a pixel of the ideal coordinate", async () => {
  const original = await movie(hdTake);
  for (const width of [720, 1080]) {
    const cut = {...hdRef, width, height: width * 16 / 9};
    const picks = await movingFrames({...hdEdit, reference: cut}, await movie(cut), [original], () => {});
    // Odd offsets on the original 1280 grid land between native columns.
    // Either nearest integer represents that half-pixel location.
    assert.equal(picks.length, length);
    picks.forEach((p,i) => {
      assert.equal(p?.sourceId, sourceId);
      assert.equal(p?.sourceStart, start+i);
      assert.ok(Number.isInteger(p!.x) && Math.abs(p!.x - 1.5 * (876-3*i)) <= .5);
    });
  }
});

test("native 1080p crops preserve exact source columns, even those skipped by a 1280-wide grid", async () => {
  const original = await movie(hdTake, false, true);
  for (const width of [720,1080]) {
    const cut = {...hdRef, width, height: width * 16 / 9};
    const picks = await movingFrames({...hdEdit, reference:cut}, await movie(cut,false,true), [original], () => {});
    assert.deepEqual(picks, edge.map((_,i) => ({sourceId,sourceStart:start+i,x:1314-5*i})));
  }
});

test("the UHD sample budget includes every take and the 1214 columns of each portrait frame", () => {
  const take = {...hdTake, width:3840, height:2160};
  const check = (other:Clip) => motionIssue({...hdEdit, reference:{...hdRef,frameCount:900},
    sources:[{...take,frameCount:1000}, {...other,id:"B"}]});
  assert.equal(check({...take,frameCount:26}), null);
  assert.equal(check({...take,frameCount:27}), "MOTION_LIMIT");
  assert.equal(check(hdTake), "MOTION_FORMAT");
});

test("an unseeded UHD pan reaches both edges and rejects a shifted duplicate", () => {
  const grid = motionGrid(3840);
  assert.equal(grid.crop,1214);
  assert.equal(grid.travel,2626);
  assert.equal(grid.travel % grid.probeStep,0);
  const source = Array.from({length:46}, (_,t) => {
    const values = new Uint8Array(grid.width*grid.rows);
    for (let i=0; i<values.length; i++) {
      const x=i%grid.width;
      values[i]=texture(x,Math.floor(i/grid.width),t)+Math.round(36*x/grid.width);
    }
    return values;
  });
  const unlinked = {...shot, status:"missing" as const, alternatives:[]};
  const takes = new Map([[sourceId,source]]);
  const path = (last:number) => expected.map((p,i) => ({...p,x:Math.round(last*i/(length-1))}));
  function search(last:number) {
    const ref = path(last).map(({sourceStart,x}) => {
      const strip = new Uint8Array(grid.rows*grid.crop);
      for (let row=0;row<grid.rows;row++) {
        const at=row*grid.width+x;
        strip.set(source[sourceStart].subarray(at,at+grid.crop),row*grid.crop);
      }
      return strip;
    });
    return searchMotion(ref,takes,[unlinked],undefined,grid);
  }
  assert.deepEqual(search(2626),path(2626));
  assert.deepEqual(search(2624),path(2624));
  takes.set("copy",source.map(frame => {
    const shifted = new Uint8Array(frame.length);
    for (let at=0;at<frame.length;at+=grid.width) {
      shifted.set(frame.subarray(at,at+grid.width-2),at+2);
    }
    return shifted;
  }));
  assert.deepEqual(search(2624),none);
});
