import { EncodedPacketSink, type InputVideoTrack, VideoSampleSink, WEBM } from "mediabunny";
import { videoWindow } from "./core/presentation.ts";

async function bounds(file: File, track: InputVideoTrack) {
  const format = await track.input.getFormat();
  return format === WEBM ? null : videoWindow(file,track.number);
}

// A timestamp beyond the end in decode order need not be the last picture.
// Filter individual packets before sorting, including on project reopen.
export async function pictureTimes(file: File, track: InputVideoTrack, limit: number, issue: string) {
  const window = await bounds(file,track);
  const timestamps: number[] = [];
  const sink = new EncodedPacketSink(track);
  for await (const packet of sink.packets(undefined,undefined,{metadataOnly:true})) {
    const t = packet.timestamp;
    if (window && (t < window.start || t >= window.end)) continue;
    if (timestamps.length >= limit) throw new Error(issue);
    timestamps.push(t);
  }
  return timestamps;
}

// Keep keyframe dependencies available to the decoder. Its range iterator
// may also yield the preceding picture if there is no exact frame at zero.
export async function* pictures(file: File, track: InputVideoTrack) {
  const window = await bounds(file,track);
  const sink = new VideoSampleSink(track);
  for await (const sample of sink.samples(window?.start,window?.end)) {
    if (window && sample.timestamp < window.start) sample.close();
    else yield sample; // Caller owns this sample.
  }
}
