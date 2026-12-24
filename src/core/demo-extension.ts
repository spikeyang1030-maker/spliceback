import type { Edit } from "./types.ts";

// The link identifies an occurrence in the fixed-crop demo, not just
// a filename. The first and last shots use the same take at different times.
const placements = [
  {start:0,   end:55,  name:"skyline.mp4", total:193, first:8},
  {start:55,  end:118, name:"geese.mp4", total:200,   first:52},
  {start:118, end:185, name:"station.mp4", total:300, first:9},
  {start:185, end:240, name:"skyline.mp4", total:193, first:127},
];

/** Apply a single inclusive source frame only after fresh recovery confirms
 * the published sample. A stale or malformed link opens ordinary review. */
export function demoExtension(edit: Edit, query: URLSearchParams) {
  const values = query.getAll("extend");
  if (values.length !== 1 || !edit.portrait || edit.reference.name !== "offset.mp4" ||
      edit.reference.fps !== 24 || edit.reference.frameCount !== 240 || edit.segments.length !== placements.length) return;
  const request = /^(0|[1-9]\d{0,2})-(0|[1-9]\d{0,2})$/.exec(values[0]);
  if (!request) return;
  const start = Number(request[1]), frame = Number(request[2]);
  const index = placements.findIndex(p=>p.start===start);
  if (index < 0) return;
  const takes = edit.segments.map(s=>edit.sources.find(c=>c.id===s.match?.sourceId));
  for (const [i,p] of placements.entries()) {
    const s = edit.segments[i];
    if (s.start!==p.start || s.end!==p.end || s.status!=="matched" ||
        s.match?.sourceStart!==p.first || takes[i]?.name!==p.name ||
        takes[i].frameCount!==p.total || takes[i].fps!==24) return;
  }
  const p = placements[index];
  const last = p.first + p.end - p.start - 1;
  if (frame >= p.total || (frame >= p.first && frame <= last)) return;
  const before = Math.max(0,p.first-frame), after = Math.max(0,frame-last);
  const trims = placements.map((_,i)=>i===index ? {before,after} : {before:0,after:0});
  return {frame:before ? start : p.end-1, trims};
}
