import { cropWidth } from "./core/portrait-geometry.ts";

/** Visible comparison only. No effect on the offset, score or matching decision. */
export function difference(first: HTMLVideoElement, other: HTMLVideoElement, target: HTMLCanvasElement, cropX?:number) {
  // Normalize proxies to the aspect ratio of the proposed source. Bound the
  // readback even for 4K and portrait clips.
  const width = cropX===undefined ? other.videoWidth : cropWidth(other.videoHeight);
  const scale = Math.min(1, 640 / Math.max(width,other.videoHeight));
  const w = target.width = Math.max(1,Math.round(width * scale));
  const h = target.height = Math.max(1,Math.round(other.videoHeight * scale));
  const ctx = target.getContext("2d", {willReadFrequently:true,alpha:false})!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(first,0,0,w,h);
  const out = ctx.getImageData(0,0,w,h);
  if (cropX===undefined) ctx.drawImage(other,0,0,w,h);
  else ctx.drawImage(other,cropX,0,width,other.videoHeight,0,0,w,h);
  const source = ctx.getImageData(0,0,w,h).data;
  for (let i = 0; i < source.length; i+=4) {
    for (let j=i; j<i+3; j++) out.data[j] = 4 * Math.abs(out.data[j] - source[j]);
  }
  ctx.putImageData(out,0,0);
}
