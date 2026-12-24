import { BlobSource, EncodedPacketSink, Input, MP4, QTFF, WEBM } from "mediabunny";
import { packetRates, type FileInfo } from "./core/footage.ts";
import { MAX_FRAMES } from "./core/timing.ts";

/** Advisory only. The normal decoder still validates timestamps and geometry
 * against the pictures it actually receives. No frames are decoded here. */
async function inspectFile(file: File, budget: number) {
  const info: FileInfo = {width:0, height:0, rates:[], count:0};
  const input = new Input({formats:[MP4,QTFF,WEBM], source:new BlobSource(file)});
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video) return {...info, issue:"NO_VIDEO"};
    info.width = await video.getDisplayWidth();
    info.height = await video.getDisplayHeight();
    if (!await video.canDecode()) return {...info, issue:"CODEC"};
    const sink = new EncodedPacketSink(video);
    const times: number[] = [];
    for await (const packet of sink.packets(undefined,undefined,{metadataOnly:true})) {
      if (times.length >= budget) return {...info, issue:"LIMIT"};
      times.push(packet.timestamp);
    }
    info.count = times.length;
    try { info.rates = packetRates(times); }
    catch (error) { info.issue = (error as Error).message; }
    return info;
  } catch {
    return {...info, issue:"UNREADABLE"};
  } finally { input.dispose(); }
}

export async function inspectFootage(files: File[], progress: (index:number) => void) {
  const results: FileInfo[] = [];
  let left = MAX_FRAMES;
  for (const [i,file] of files.entries()) {
    progress(i);
    const info = left > 0 ? await inspectFile(file,left) :
      {width:0, height:0, rates:[], count:0, issue:"LIMIT"};
    results.push(info);
    left = info.issue === "LIMIT" ? 0 : left-info.count;
  }
  return results;
}
