import { readAudioGuide } from "./audio-media.ts";
import { findAudioAnchors } from "./core/audio-index.ts";
import { audioEdit } from "./core/audio-align.ts";

function peaks(samples: Float32Array) {
  const bins = new Float32Array(Math.min(2048,samples.length));
  for (let i=0;i<samples.length;i++) {
    const pos = Math.floor(i*bins.length/samples.length);
    bins[pos] = Math.max(bins[pos],Math.abs(samples[i]));
  }
  return bins;
}

self.onmessage = async ({ data }: MessageEvent<{ camera: File; mix: File }>) => {
  try {
    const report = (stage: string) => (ratio: number) => self.postMessage({stage,ratio});
    const source = await readAudioGuide(data.camera,"video",report("camera"));
    const mix = await readAudioGuide(data.mix,"mix",report("mix"));
    const anchors = findAudioAnchors(source.samples,mix.samples,report("search"));
    const edit = audioEdit(source.video!,data.mix.name,source.samples,mix.samples,anchors,mix.duration);
    self.postMessage({edit, peaks:peaks(mix.samples)});
  } catch (error) {
    self.postMessage({error:error instanceof Error ? error.message : "AUDIO_DECODE"});
  }
};
