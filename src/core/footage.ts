import { isPortrait, isWide } from "./portrait-geometry.ts";
import { frameRates } from "./timing.ts";

export interface FileInfo {
  width: number;
  height: number;
  rates: number[];
  count: number;
  issue?: string;
}

// Packet order can differ from display order (e.g. H.264 with B frames).
// Keep every viable grid. Millisecond timestamps on a short clip may not
// distinguish 24 from 24000/1001 until the rest of the batch is known.
export function packetRates(timestamps: number[]) {
  return frameRates(timestamps.sort((a,b) => a-b));
}

/** A format hint, independent of any match between the pictures. */
export function portraitInSet(files: FileInfo[]) {
  if (files.length<2 || files.some(info=>info.issue)) return -1;
  const i = files.findIndex(f=>isPortrait(f.width,f.height));
  return i>=0 && files.every((f,j)=>j===i || isWide(f.width,f.height)) ? i : -1;
}

export function checkFootage(files: FileInfo[], portrait: boolean) {
  const ref = files[0];
  const issues = files.map(({width,height,issue}, index) => {
    if (issue) return issue;
    if (portrait && !index && !isPortrait(width,height)) return "PORTRAIT";
    if (portrait && index && !isWide(width,height)) return "WIDE";
    if (index && ref.rates.length && !ref.rates.some(fps => files[index].rates.includes(fps))) return "MIXED";
    return "";
  });
  // If the reference admits two rates and different takes each require
  // one of them, neither take is individually at fault. Never pick a side.
  const common = ref.rates.filter(rate => files.every((f,i) => issues[i] || f.rates.includes(rate)));
  const conflict = !issues[0] && !common.length;
  const limit = issues.includes("LIMIT");
  const flagged = issues.flatMap((issue,i) => issue ? [i] : []);
  const canExclude = !issues[0] && !conflict && !limit && flagged.length > 0 && flagged.length < files.length-1;
  return {issues, conflict, limit, flagged, canExclude, warning: conflict || flagged.length > 0};
}
