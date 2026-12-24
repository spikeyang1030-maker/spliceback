declare const MEDIA: {name: string, data: string}[];
declare const SILENT: {size: number, prefix: string, offset: number};

export function wideExercise() { return MEDIA[0].name === "offset.mp4"; }
export function clockExercise() { return MEDIA[0].name === "finished.mp4"; }

export function sampleMedia(savedSize?: number) {
  return MEDIA.map(({name,data}) => {
    const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
    if (name === "reference.mp4" && savedSize === SILENT.size) {
      const header = Uint8Array.from(atob(SILENT.prefix), c => c.charCodeAt(0));
      const video = bytes.subarray(SILENT.offset, SILENT.offset + SILENT.size - header.length);
      return new File([header,video], name, {type:"video/mp4"});
    }
    return new File([bytes], name, { type: "video/mp4" });
  });
}

export function isSampleSet(files: {name:string}[]) {
  return files.length === MEDIA.length && files[0].name === MEDIA[0].name &&
    files.every(f => MEDIA.some(m => m.name === f.name));
}
