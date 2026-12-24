declare const MEDIA: {name: string, data: string}[];
declare const TRACKING: {name:string, data:string} | null;
declare const SILENT: {size: number, prefix: string, offset: number} | null;

export function hasSample() { return MEDIA.length > 0; }
export function wideExercise() { return MEDIA[0]?.name === "offset.mp4"; }
export function clockExercise() { return MEDIA[0]?.name === "finished.mp4"; }

// The missing-take exercise runs the same matcher with one recording withheld.
export function sampleMedia(savedSize?: number, omitTake = false, tracking = false) {
  const media=tracking && TRACKING ? [TRACKING,...MEDIA.slice(1)] :
    wideExercise() && omitTake ? MEDIA.filter(m=>m.name!=="geese.mp4") : MEDIA;
  return media.map(({name,data}) => {
    const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
    if (SILENT && name === "reference.mp4" && savedSize === SILENT.size) {
      const header = Uint8Array.from(atob(SILENT.prefix), c => c.charCodeAt(0));
      const video = bytes.subarray(SILENT.offset, SILENT.offset + SILENT.size - header.length);
      return new File([header,video], name, {type:"video/mp4"});
    }
    return new File([bytes], name, { type: "video/mp4" });
  });
}

export function isSampleSet(files: {name:string}[]) {
  if (!hasSample()) return false;
  if (TRACKING && files[0]?.name===TRACKING.name) {
    return files.length===MEDIA.length && files.slice(1).every(f=>MEDIA.slice(1).some(m=>m.name===f.name));
  }
  const partial = wideExercise() && files.length === MEDIA.length - 1 && !files.some(f=>f.name==="geese.mp4");
  return (partial || files.length === MEDIA.length) && files[0]?.name === MEDIA[0]?.name &&
    files.every(f => MEDIA.some(m => m.name === f.name));
}

export function reopenSample(files: {name:string,size:number}[]) {
  if (!isSampleSet(files)) throw new Error("SESSION_FILES");
  return sampleMedia(files[0].size,files.length!==MEDIA.length,files[0].name===TRACKING?.name);
}
