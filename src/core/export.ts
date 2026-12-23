import { validateEdit } from "./timing.ts";
import type { Clip, Edit } from "./types.ts";

/** Resolve the cut list once for all formats. Never promote an alternative to a match. */
function cuts(edit: Edit) {
  validateEdit(edit);
  const { reference, sources, segments } = edit;
  const byId = new Map(sources.map(source => [source.id, source]));
  for (const clip of [reference, ...sources]) {
    if (!clip.name || /[/\\\0]/.test(clip.name) || clip.name === "." || clip.name === "..") {
      throw new Error("Expected a filename without a directory.");
    }
  }

  return segments.map(({ start, end, status, match }) => {
    const clip = match ? byId.get(match.sourceId)! : reference;
    const input = match?.sourceStart ?? start;
    const output = input + (end - start);
    const name = match ? clip.name : `[${status.toUpperCase()}] ${clip.name}`;
    const manual = match?.manual ?? false;
    const score = manual ? null : match?.score ?? null;
    return { start, end, status, clip, input, output, name, score, manual };
  });
}

// Encode the original path components exactly once, including literal % and #.
function mediaPrefix(root: string): string {
  const path = root.trim().replaceAll("\\", "/");
  if (!path) return "";
  const drive = path.match(/^[a-z]:\//i)?.[0];
  if (!drive && !/^\/(?!\/)/.test(path)) {
    throw new Error("Enter an absolute local folder such as C:\\Media or /Volumes/Media.");
  }
  const parts = path.slice(drive?.length ?? 1).split("/").filter(Boolean);
  const folder = parts.map(part => encodeURIComponent(part) + "/").join("");
  return new URL(`file:///${drive ?? ""}${folder}`).href;
}

export function toOtio(edit: Edit, mediaRoot = ""): string {
  const prefix = mediaPrefix(mediaRoot);
  const { fps: rate, name } = edit.reference;
  const time = (value: number) => ({ OTIO_SCHEMA: "RationalTime.1", rate, value });
  const range = (start: number, duration: number) => ({
    OTIO_SCHEMA: "TimeRange.1", start_time: time(start), duration: time(duration),
  });
  const item = { metadata: {}, source_range: null, effects: [], markers: [], enabled: true };
  const children = cuts(edit).map(cut => ({
    ...item, OTIO_SCHEMA: "Clip.2", name: cut.name,
    metadata: { spliceback: { status: cut.status, score: cut.score, manual: cut.manual } },
    source_range: range(cut.input, cut.end - cut.start),
    active_media_reference_key: "DEFAULT_MEDIA",
    media_references: {
      DEFAULT_MEDIA: {
        OTIO_SCHEMA: "ExternalReference.1", name: cut.clip.name, metadata: {},
        available_range: range(0, cut.clip.frameCount),
        target_url: prefix + encodeURIComponent(cut.clip.name),
      },
    },
  }));
  const track = { ...item, OTIO_SCHEMA: "Track.1", name: "V1", kind: "Video", children };
  return JSON.stringify({
    OTIO_SCHEMA: "Timeline.1", metadata: {}, name: `SpliceBack - ${name}`,
    global_start_time: time(0),
    tracks: { ...item, OTIO_SCHEMA: "Stack.1", name: "tracks", children: [track] },
  }, null, 2);
}

function xml(text: string): string {
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/u.test(text)) {
    throw new Error("Rename files containing XML control characters before exporting.");
  }
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&apos;").replaceAll("\r", "&#13;");
}

export function toXmeml(edit: Edit, mediaRoot = ""): string {
  const prefix = mediaPrefix(mediaRoot);
  const { reference } = edit;
  const base = Math.round(reference.fps);
  const ntsc = !Number.isInteger(reference.fps);
  if (ntsc && Math.abs(reference.fps - base * 1000 / 1001) > 0.0001) {
    throw new Error("FCP 7 XML requires an integer or NTSC frame rate.");
  }
  const rate = `<rate><timebase>${base}</timebase><ntsc>${ntsc ? "TRUE" : "FALSE"}</ntsc></rate>`;
  const timecode = `<timecode>${rate}<frame>0</frame><displayformat>NDF</displayformat></timecode>`;
  const format = ({ width, height }: Clip) =>
    `<samplecharacteristics>${rate}<width>${width}</width><height>${height}</height>` +
    `<pixelaspectratio>square</pixelaspectratio><fielddominance>none</fielddominance></samplecharacteristics>`;

  const files = new Map<Clip, string>();
  function file(clip: Clip): string {
    const existing = files.get(clip);
    if (existing) return `<file id="${existing}"/>`;
    const id = `file-${files.size + 1}`;
    files.set(clip, id);
    const path = prefix + encodeURIComponent(clip.name);
    return `<file id="${id}">
              <name>${xml(clip.name)}</name><pathurl>${xml(path)}</pathurl>
              ${rate}<duration>${clip.frameCount}</duration>${timecode}
              <media><video>${format(clip)}</video></media>
            </file>`;
  }
  const items = cuts(edit).map((cut, index) => `          <clipitem id="clipitem-${index + 1}">
            <name>${xml(cut.name)}</name><enabled>TRUE</enabled>
            <duration>${cut.clip.frameCount}</duration>${rate}
            <start>${cut.start}</start><end>${cut.end}</end>
            <in>${cut.input}</in><out>${cut.output}</out>
            ${file(cut.clip)}
          </clipitem>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="5">
  <sequence id="sequence-1">
    <name>SpliceBack - ${xml(reference.name)}</name>
    <duration>${reference.frameCount}</duration>${rate}
    ${timecode}
    <media>
      <video>
        <format>${format(reference)}</format>
        <track>
${items.join("\n")}
        </track>
      </video>
    </media>
  </sequence>
</xmeml>
`;
}

// CSV quoting alone doesn't stop spreadsheet applications from evaluating formulas.
function csvName(name: string): string {
  const prefix = /^\s*[=+\-@＝＋－＠\t\r\n]/u.test(name) ? "'" : "";
  return `"${prefix}${name.replaceAll('"', '""')}"`;
}

export function toCsv(edit: Edit): string {
  const rows = cuts(edit).map(cut => [
    cut.start, cut.end, cut.status, csvName(cut.clip.name), cut.input, cut.output, cut.score,
  ].join(","));
  return "timeline_in,timeline_out,status,media,source_in,source_out,score\r\n" + rows.join("\r\n") + "\r\n";
}
