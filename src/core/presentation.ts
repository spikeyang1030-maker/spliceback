// AAC packets can cover the full cut while the movie's edit list plays
// only a prefix. Inspect the audio presentation in addition to the packet
// grid. Read small headers at known boundaries, never scan media payloads.
interface Box { type: string; start: number; end: number }

function size64(view: DataView, pos: number): number {
  const value = Number(view.getBigUint64(pos));
  if (!Number.isSafeInteger(value)) throw new Error("Invalid box size or time");
  return value;
}
function single(boxes: Box[], type: string) {
  const entries = boxes.filter(b => b.type === type);
  if (entries.length !== 1) throw new Error("Expected one " + type);
  return entries[0];
}

export async function coversPicture(file: Blob, seconds: number, sampleRate: number): Promise<boolean> {
  let budget = 1024;
  async function read(box: Box, max = 36) {
    const data = await file.slice(box.start, Math.min(box.end, box.start + max)).arrayBuffer();
    return new DataView(data);
  }
  async function children(parent: Box) {
    const result: Box[] = [];
    let pos = parent.start;
    while (pos < parent.end) {
      if (--budget < 0) throw new Error("Excessive box count");
      const head = await read({start:pos,end:parent.end,type:""},16);
      const size = head.getUint32(0);
      const type = String.fromCharCode(...new Uint8Array(head.buffer,4,4));
      const start = pos + (size === 1 ? 16 : 8);
      const end = size === 0 ? parent.end : pos + (size === 1 ? size64(head,8) : size);
      if (end < start || end > parent.end) throw new Error("Invalid box bounds");
      result.push({type,start,end});
      pos = end;
    }
    return result;
  }
  async function header(box: Box) {
    const data = await read(box);
    const version = data.getUint8(0);
    if (version > 1) throw new Error("Unknown header version");
    return {data, wide:version === 1};
  }
  async function timescale(box: Box) {
    const {data,wide} = await header(box);
    return data.getUint32(wide ? 20 : 12);
  }
  try {
    const top = await children({type:"",start:0,end:file.size});
    const movie = await children(single(top,"moov"));
    if (top.some(b => b.type === "moof") || movie.some(b => b.type === "mvex")) return false;
    const scale = await timescale(single(movie,"mvhd"));
    if (!scale || !(seconds > 0) || !(sampleRate > 0)) return false;
    const covers = (ticks: number) => ticks/scale >= seconds - 0.00101 &&
      ticks/scale <= seconds + 1024/sampleRate + 0.00101;
    let found = false;
    for (const trak of movie.filter(b => b.type === "trak")) {
      const track = await children(trak);
      const media = await children(single(track,"mdia"));
      const handler = await read(single(media,"hdlr"),12);
      if (handler.getUint32(8) !== 0x736f756e) continue; // soun
      if (found) return false;
      found = true;
      const {data,wide} = await header(single(track,"tkhd"));
      if (!covers(wide ? size64(data,28) : data.getUint32(20))) return false;
      if (!track.some(b => b.type === "edts")) continue;
      const edits = await children(single(track,"edts"));
      const list = single(edits,"elst");
      const entry = await header(list);
      const v = entry.data;
      if (v.getUint32(4) !== 1 || list.end - list.start !== (entry.wide ? 28 : 20)) return false;
      const length = entry.wide ? size64(v,8) : v.getUint32(8);
      const start = entry.wide ? Number(v.getBigInt64(16)) : v.getInt32(12);
      const rate = v.getUint32(entry.wide ? 24 : 16);
      const mediaScale = await timescale(single(media,"mdhd"));
      if (!covers(length) || rate !== 0x10000 || !mediaScale || start < 0) return false;
      if (start !== 0 && Math.abs(start/mediaScale - 1024/sampleRate) > 0.00101) return false;
    }
    return found;
  } catch {
    // A damaged or unsupported movie header cannot authorize an audio track.
    return false;
  }
}
