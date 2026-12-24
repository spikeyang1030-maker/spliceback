import { framingFilter, portraitMltPlan } from "./portrait-mlt.ts";
import { isPortrait, isWide } from "./portrait-geometry.ts";
import { roughCutPlan } from "./rough-cut.ts";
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
    const manual = status === "kept" || !!match?.manual;
    const score = manual ? null : match?.score ?? null;
    return { start, end, status, clip, input, output, name, score, manual };
  });
}

/** Only the footage on V1 determines the project size. Unused takes,
 * alternatives and the optional reference on A1 have no bearing on it. */
function originalPlan(edit: Edit, list: ReturnType<typeof cuts>, format: "mlt" | "xml") {
  const { reference, portrait } = edit;
  const first = list.find(cut => cut.status === "matched");
  if (!first) return null;
  const {width, height} = first.clip;
  if (portrait === true) {
    if (!isPortrait(reference.width, reference.height) || !isWide(width, height)) return null;
  } else if (width <= reference.width || height <= reference.height ||
             width * reference.height !== height * reference.width) return null;
  let matchedFrames = 0;
  for (const cut of list) {
    if (cut.status !== "matched") continue;
    if (cut.clip.width !== width || cut.clip.height !== height) return null;
    matchedFrames += cut.end - cut.start;
  }
  const referenceFrames = reference.frameCount - matchedFrames;
  // A portrait fallback has no picture for the sides of a wide frame.
  if (portrait === true && referenceFrames) return null;
  // XML importers differ in how they scale lower-resolution shots.
  return { width, height, matchedFrames, referenceFrames, available: format === "mlt" || !referenceFrames };
}

export function originalSizePlan(edit: Edit, format: string) {
  if (format !== "mlt" && format !== "xml") return null;
  return originalPlan(edit, cuts(edit), format);
}

function projectSize(edit: Edit, list: ReturnType<typeof cuts>, format: "mlt" | "xml", originalSize: boolean) {
  if (originalSize === false) return edit.reference;
  const plan = originalPlan(edit, list, format);
  if (originalSize !== true || !plan?.available) throw new Error("ORIGINAL_SIZE");
  return plan;
}

// Encode the original path components exactly once, including literal % and #.
function localFolder(root: string): string {
  const path = root.trim().replaceAll("\\", "/");
  if (!path) return "";
  if (!/^[a-z]:\//i.test(path) && !/^\/(?!\/)/.test(path)) {
    throw new Error("Enter an absolute local folder such as C:\\Media or /Volumes/Media.");
  }
  return path.replace(/\/+$/, "") + "/";
}
function mediaPrefix(root: string): string {
  const path = localFolder(root);
  if (!path) return "";
  const drive = path.match(/^[a-z]:\//i)?.[0];
  const parts = path.slice(drive?.length ?? 1).split("/").filter(Boolean);
  const folder = parts.map(part => encodeURIComponent(part) + "/").join("");
  return new URL(`file:///${drive ?? ""}${folder}`).href;
}

export function toOtio(edit: Edit, mediaRoot = "", includeMix = false): string {
  const prefix = mediaPrefix(mediaRoot);
  const { fps: rate, name } = edit.reference;
  const time = (value: number) => ({ OTIO_SCHEMA: "RationalTime.1", rate, value });
  const range = (start: number, duration: number) => ({
    OTIO_SCHEMA: "TimeRange.1", start_time: time(start), duration: time(duration),
  });
  const item = { metadata: {}, source_range: null, effects: [], markers: [], enabled: true };
  const clip = (media: Clip, label: string, start: number, duration: number, metadata = {}) => ({
    ...item, OTIO_SCHEMA: "Clip.2", name: label, metadata,
    source_range: range(start, duration),
    active_media_reference_key: "DEFAULT_MEDIA",
    media_references: {
      DEFAULT_MEDIA: {
        OTIO_SCHEMA: "ExternalReference.1", name: media.name, metadata: {},
        available_range: range(0, media.frameCount),
        target_url: prefix + encodeURIComponent(media.name),
      },
    },
  });
  const children = cuts(edit).map(cut => clip(cut.clip, cut.name, cut.input, cut.end - cut.start, {
    spliceback: { status: cut.status, score: cut.score, manual: cut.manual },
  }));
  const tracks = [{ ...item, OTIO_SCHEMA: "Track.1", name: "V1", kind: "Video", children }];
  // The caller verifies the reference has one usable mix before opting in.
  if (includeMix) {
    tracks.push({
      ...item, OTIO_SCHEMA: "Track.1", name: "A1", kind: "Audio",
      children: [clip(edit.reference, name, 0, edit.reference.frameCount)],
    });
  }
  return JSON.stringify({
    OTIO_SCHEMA: "Timeline.1", metadata: {}, name: `SpliceBack - ${name}`,
    global_start_time: time(0),
    tracks: { ...item, OTIO_SCHEMA: "Stack.1", name: "tracks", children: tracks },
  }, null, 2);
}

function xml(text: string): string {
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/u.test(text)) {
    throw new Error("Rename files containing XML control characters before exporting.");
  }
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&apos;").replaceAll("\r", "&#13;");
}

export function toXmeml(edit: Edit, mediaRoot = "", originalSize = false): string {
  const prefix = mediaPrefix(mediaRoot);
  const { reference } = edit;
  const base = Math.round(reference.fps);
  const ntsc = !Number.isInteger(reference.fps);
  if (ntsc && Math.abs(reference.fps - base * 1000 / 1001) > 0.0001) {
    throw new Error("FCP 7 XML requires an integer or NTSC frame rate.");
  }
  const rate = `<rate><timebase>${base}</timebase><ntsc>${ntsc ? "TRUE" : "FALSE"}</ntsc></rate>`;
  const timecode = `<timecode>${rate}<frame>0</frame><displayformat>NDF</displayformat></timecode>`;
  const format = ({ width, height }: Pick<Clip, "width" | "height">) =>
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
  const list = cuts(edit);
  const size = projectSize(edit, list, "xml", originalSize);
  const items = list.map((cut, index) => `          <clipitem id="clipitem-${index + 1}">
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
        <format>${format(size)}</format>
        <track>
${items.join("\n")}
        </track>
      </video>
    </media>
  </sequence>
</xmeml>
`;
}

export function toMlt(edit: Edit, mediaRoot = "", includeMix = false, originalSize = false): string {
  return mlt(edit, mediaRoot, includeMix ? "videoWithMix" : "video", originalSize);
}

/** Rebuild the 9:16 composition with independently editable Shotcut filters. */
export function toPortraitMlt(edit: Edit, mediaRoot = "", includeMix = false): string {
  const plan = portraitMltPlan(edit);
  if (!plan) throw new Error("NO_FRAMING");
  return mlt(edit, mediaRoot, includeMix ? "videoWithMix" : "video", false, plan);
}

/** Silent landscape timeline. MLT fits each portrait fallback to the
 * project height, leaving the sides black and the full clip editable. */
export function toRoughMlt(edit: Edit, mediaRoot = ""): string {
  return mlt(edit, mediaRoot, "rough", false);
}

/** Link sound and picture to the very same source intervals on V1.
 * The caller checks the audio tracks in the actual files before offering this option. */
export function toSourceMlt(edit: Edit, originalSize = false): string {
  return mlt(edit, "", "sourceSound", originalSize);
}

/** A finished audio file supplies A1 only. Unresolved picture stays blank. */
export function toAudioMlt(edit: Edit, mediaRoot = ""): string {
  const { reference, sources } = edit;
  if (sources.length !== 1 || sources[0].width !== reference.width ||
      sources[0].height !== reference.height) throw new Error("DATA");
  return mlt(edit, mediaRoot, "audioConform", false);
}

type MltMode = "video" | "videoWithMix" | "audioConform" | "sourceSound" | "rough";

/** MLT uses inclusive out points and plain filesystem paths. Each entry
 * trims a reusable, full-length source chain, preserving the handles. */
function mlt(edit: Edit, mediaRoot: string, mode: MltMode, originalSize: boolean,
             framing?: NonNullable<ReturnType<typeof portraitMltPlan>>) {
  const includeMix = mode === "videoWithMix" || mode === "audioConform";
  const sourceSound = mode === "sourceSound";
  const rough = mode === "rough" ? roughCutPlan(edit) : null;
  if (mode === "rough" && !rough) throw new Error("ORIGINAL_SIZE");
  const list = cuts(edit);
  if (sourceSound && list.some(item => item.status !== "matched")) throw new Error("RECUT_UNMATCHED");
  const folder = localFolder(mediaRoot);
  const {frameCount, fps} = edit.reference;
  const {width, height} = rough ?? projectSize(edit, list, "mlt", originalSize);
  const denominator = Number.isInteger(fps) ? 1 : 1001;
  const numerator = Math.round(fps * denominator);
  const gcd = (a:number,b:number):number => b ? gcd(b,a % b) : a;
  const ratio = gcd(width,height);
  const id = new Map<string,string>();
  const chains:string[] = [], bin:string[] = [], entries:string[] = [];
  for (const [i,cut] of list.entries()) {
    const filter = framing?.shots[i];
    // A manual link without a measured crop can be used in a wide project.
    // For a portrait reconstruction the only known framing is the edit itself.
    const fallback = framing && !filter;
    const {clip,input,output,status} = fallback ?
      {clip:edit.reference, input:cut.start, output:cut.end, status:cut.status} : cut;
    if (mode === "audioConform" && status !== "matched") {
      if (status === "kept") throw new Error("DATA");
      entries.push('    <blank length="' + (output-input) + '"/>');
      continue;
    }
    const addChain = (key:string, effects:string[] = []) => {
      if (clip.name.includes(":")) throw new Error("NAME");
      const caption = rough && clip === edit.reference ? "[Portrait fallback] " + clip.name : clip.name;
      chains.push(
        '  <chain id="' + key + '" out="' + (clip.frameCount-1) + '">',
        '    <property name="length">' + clip.frameCount + '</property>',
        '    <property name="resource">' + xml(folder + clip.name) + '</property>',
        '    <property name="mlt_service">avformat</property>',
        sourceSound ? '    <property name="astream">0</property>' : '    <property name="audio_index">-1</property>',
        '    <property name="shotcut:caption">' + xml(caption) + '</property>',
        ...effects,
        '  </chain>',
      );
    };
    if (!id.has(clip.id)) {
      const key = "chain" + id.size;
      id.set(clip.id,key);
      addChain(key);
      bin.push('    <entry producer="' + key + '" in="0" out="' + (clip.frameCount-1) + '"/>');
    }
    // A take may appear twice with different framing at the same source time.
    // Keep the bin clean and give each filtered entry its own full-length chain.
    const producer = filter ? "shot" + i : id.get(clip.id)!;
    if (filter) addChain(producer,framingFilter(filter,input,output));
    entries.push('    <entry producer="' + producer + '" in="' + input + '" out="' + (output-1) + '"/>');
  }
  const end = frameCount - 1;
  if (includeMix) {
    // The reference may also appear muted on V1. Keep its audio independent
    // and select the first audio stream regardless of container stream order.
    const {name} = edit.reference;
    if (name.includes(":")) throw new Error("NAME");
    chains.push(
      '  <chain id="mix" out="' + end + '">',
      '    <property name="length">' + frameCount + '</property>',
      '    <property name="resource">' + xml(folder + name) + '</property>',
      '    <property name="mlt_service">avformat</property>',
      '    <property name="video_index">-1</property>',
      '    <property name="astream">0</property>',
      '    <property name="shotcut:caption">' + xml(name) + ' (A1)</property>',
      '  </chain>',
    );
    bin.push('    <entry producer="mix" in="0" out="' + end + '"/>');
  }
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<mlt LC_NUMERIC="C" title="SpliceBack">',
    '  <profile width="' + width + '" height="' + height + '" progressive="1" sample_aspect_num="1" sample_aspect_den="1"' +
      ' display_aspect_num="' + width/ratio + '" display_aspect_den="' + height/ratio + '"' +
      ' frame_rate_num="' + numerator + '" frame_rate_den="' + denominator + '" colorspace="709"/>',
    ...chains,
    '  <playlist id="main_bin">',
    '    <property name="xml_retain">1</property>',
    ...bin,
    '  </playlist>',
    '  <producer id="black" out="' + end + '">',
    '    <property name="length">' + frameCount + '</property>',
    '    <property name="resource">black</property>',
    '    <property name="mlt_service">color</property>',
    '  </producer>',
    '  <playlist id="background">',
    '    <entry producer="black" in="0" out="' + end + '"/>',
    '  </playlist>',
    '  <playlist id="playlist0">',
    '    <property name="shotcut:video">1</property>',
    '    <property name="shotcut:name">V1</property>',
    ...entries,
    '  </playlist>',
    ...(includeMix ? [
      '  <playlist id="playlist1">',
      '    <property name="shotcut:audio">1</property>',
      '    <property name="shotcut:name">A1</property>',
      '    <entry producer="mix" in="0" out="' + end + '"/>',
      '  </playlist>',
    ] : []),
    '  <tractor id="tractor0" in="0" out="' + end + '">',
    '    <property name="shotcut">1</property>',
    '    <property name="shotcut:projectAudioChannels">2</property>',
    '    <track producer="background"/>',
    sourceSound ? '    <track producer="playlist0"/>' : '    <track producer="playlist0" hide="audio"/>',
    ...(includeMix ? ['    <track producer="playlist1" hide="video"/>'] : []),
    ...(includeMix || sourceSound ? [
      '    <transition id="transition0">',
      '      <property name="a_track">0</property>',
      '      <property name="b_track">' + (sourceSound ? 1 : 2) + '</property>',
      '      <property name="mlt_service">mix</property>',
      '      <property name="always_active">1</property>',
      '      <property name="sum">1</property>',
      '    </transition>',
    ] : []),
    '  </tractor>',
    '</mlt>', '',
  ].join("\n");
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
