import { MAX_FRAMES, MAX_SOURCES, validateEdit } from "./timing.ts";
import { MAX_ALTERNATIVES } from "./review.ts";
import { cropWidth, isPortrait, isWide } from "./portrait-geometry.ts";
import type { Adjustment } from "./recut.ts";
import type { Candidate, Clip, Edit, Segment } from "./types.ts";

export const MAX_SESSION_BYTES = 4 * 1024 * 1024;
export const MAX_SHOTS = 10_000;
const SAMPLE_BYTES = 64 * 1024;

interface Fingerprint {
  size: number;
  sha256: string;
}

function check(ok: unknown, code = "SESSION"): asserts ok {
  if (!ok) throw new Error(code);
}

// Require exactly the fields for this version. Never spread imported objects
// into application state, including nested candidates and alternatives.
function fields(value: unknown, keys: string[]): Record<string, unknown> {
  check(value && typeof value === "object" && !Array.isArray(value));
  check(Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k)));
  return value as Record<string, unknown>;
}

function integer(n: unknown, min: number, max = MAX_FRAMES): number {
  check(typeof n === "number" && Number.isSafeInteger(n) && n >= min && n <= max);
  return n;
}

function id(value: unknown): string {
  check(typeof value === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(value));
  return value;
}

export function validName(name: unknown): name is string {
  return typeof name === "string" && name.length <= 255 && !!name.trim() &&
    name !== "." && name !== ".." && !/[/\\:\x00-\x1f\x7f-\x9f\ud800-\udfff\ufffe\uffff]/u.test(name);
}

export function nameKey(name: string): string {
  return name.normalize("NFC").toLowerCase();
}

function clip(value: unknown): Clip {
  const c = fields(value, ["id", "name", "fps", "width", "height", "frameCount"]);
  check(validName(c.name));
  const fps = c.fps;
  check(typeof fps === "number" && fps >= 1 && fps <= 120 &&
    (Number.isInteger(fps) || [24, 30, 48, 60, 120].some(n => fps === n * 1000 / 1001)));
  return {
    id: id(c.id), name: c.name, fps, frameCount: integer(c.frameCount, 3),
    width: integer(c.width, 1, 65535), height: integer(c.height, 1, 65535),
  };
}

function candidate(value: unknown, duration: number, cropLimits?: ReadonlyMap<string, number>): Candidate {
  const keys = ["sourceId", "sourceStart", "score"];
  if (value && typeof value === "object") {
    if (Object.hasOwn(value, "manual")) keys.push("manual");
    if (cropLimits && Object.hasOwn(value, "cropX")) keys.push("cropX");
    if (cropLimits && Object.hasOwn(value, "cropPath")) keys.push("cropPath");
  }
  const c = fields(value, keys);
  check(typeof c.score === "number" && c.score >= 0 && c.score <= 1);
  const result: Candidate = { sourceId: id(c.sourceId), sourceStart: integer(c.sourceStart, 0), score: c.score };
  if (Object.hasOwn(c, "manual")) {
    check(typeof c.manual === "boolean");
    result.manual = c.manual;
  }
  if (cropLimits && Object.hasOwn(c, "cropX")) {
    result.cropX = integer(c.cropX, 0, cropLimits.get(result.sourceId) ?? -1);
  }
  if (cropLimits && Object.hasOwn(c, "cropPath")) {
    check(Array.isArray(c.cropPath) && c.cropPath.length === duration);
    // Snapshot the path before fingerprinting files. validateEdit checks every pixel.
    result.cropPath = c.cropPath.slice();
  }
  return result;
}

function segment(value: unknown, cropLimits?: ReadonlyMap<string, number>): Segment {
  const s = fields(value, ["start", "end", "status", "match", "alternatives"]);
  check(s.status === "matched" || s.status === "missing" || s.status === "ambiguous" || s.status === "kept");
  check(Array.isArray(s.alternatives) && s.alternatives.length <= MAX_ALTERNATIVES);
  const start = integer(s.start, 0), end = integer(s.end, 1);
  const read = (item: unknown) => candidate(item, end - start, cropLimits);
  return {
    start, end, status: s.status,
    match: s.match === null ? null : read(s.match),
    alternatives: s.alternatives.map(read),
  };
}

export function hasCropPaths(edit: Edit): boolean {
  return edit.segments.some(s => s.match?.cropPath || s.alternatives.some(c => c.cropPath));
}

function checkedEdit(value: unknown, portrait: boolean): Edit {
  const keys = ["reference", "sources", "segments"];
  if (portrait) keys.push("portrait");
  const e = fields(value, keys);
  check(Array.isArray(e.sources) && e.sources.length >= 1 && e.sources.length <= MAX_SOURCES);
  check(Array.isArray(e.segments) && e.segments.length >= 1 && e.segments.length <= MAX_SHOTS);
  const reference = clip(e.reference), sources = e.sources.map(clip);
  let cropLimits: Map<string, number> | undefined;
  if (portrait) {
    check(e.portrait === true && isPortrait(reference.width, reference.height));
    cropLimits = new Map();
    for (const source of sources) {
      check(isWide(source.width, source.height));
      cropLimits.set(source.id, source.width - cropWidth(source.height));
    }
  }
  const edit: Edit = { reference, sources, segments: e.segments.map(item => segment(item, cropLimits)) };
  if (portrait) edit.portrait = true;
  const media = [edit.reference, ...edit.sources];
  check(new Set(media.map(c => nameKey(c.name))).size === media.length);
  check(media.reduce((n, c) => n + c.frameCount, 0) <= MAX_FRAMES);
  try {
    validateEdit(edit);
  } catch {
    throw new Error("SESSION");
  }
  return edit;
}

// A review can still have unresolved shots. Validate only the adjusted
// source ranges and keep the original reference timeline intact.
function checkedTrims(value: unknown, edit: Edit): Adjustment[] | undefined {
  check(Array.isArray(value) && value.length === edit.segments.length);
  const lengths = new Map(edit.sources.map(s => [s.id, s.frameCount]));
  const trims = edit.segments.map(({ match, start, end }, i) => {
    const t = fields(value[i], ["before", "after"]);
    const proto = Object.getPrototypeOf(t);
    check(proto === Object.prototype || proto === null);
    const before = integer(t.before, -MAX_FRAMES);
    const after = integer(t.after, -MAX_FRAMES);
    if (match) {
      const first = match.sourceStart - before;
      const limit = match.sourceStart + (end - start) + after;
      check(first >= 0 && first < limit && limit <= lengths.get(match.sourceId)!);
    } else {
      check(before === 0 && after === 0);
    }
    return { before, after };
  });
  return trims.some(t => t.before || t.after) ? trims : undefined;
}

function checkSize(text: string, code = "SESSION") {
  check(text.length <= MAX_SESSION_BYTES && new TextEncoder().encode(text).length <= MAX_SESSION_BYTES, code);
}

// Avoid allocating millions of nested/empty arrays before the schema checks.
// JSON.parse still handles syntax. The deepest field is an alternative's path.
function checkStructure(text: string) {
  let depth = 0, quoted = false;
  // Shot, adjustment, alternatives array, plus one candidate and optional path per choice.
  let containers = 6 + 2 * (MAX_SOURCES + 1) + MAX_SHOTS * (3 + 2 * (1 + MAX_ALTERNATIVES));
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted && ch === "\\") i++;
    else if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === "[" || ch === "{")) {
      depth++;
      containers--;
      check(depth <= 7 && containers >= 0);
    } else if (!quoted && (ch === "]" || ch === "}")) depth--;
  }
}

function parse(contents: string) {
  checkSize(contents);
  checkStructure(contents);
  let data: unknown;
  try {
    data = JSON.parse(contents);
  } catch {
    throw new Error("SESSION");
  }
  const keys = ["format", "version", "edit", "frame", "fingerprints"];
  check(data && typeof data === "object" && "version" in data);
  const portrait = data.version === 3 || data.version === 4;
  const hasTrims = data.version === 2 || (portrait && Object.hasOwn(data, "trims"));
  if (hasTrims) keys.push("trims");
  const p = fields(data, keys);
  check(p.format === "SpliceBack" && (p.version === 1 || p.version === 2 || portrait));
  const edit = checkedEdit(p.edit, portrait);
  check((p.version === 4) === hasCropPaths(edit));
  const trims = hasTrims ? checkedTrims(p.trims, edit) : undefined;
  const frame = integer(p.frame, 0, edit.reference.frameCount - 1);
  check(Array.isArray(p.fingerprints) && p.fingerprints.length === 1 + edit.sources.length);
  const fingerprints = p.fingerprints.map((item): Fingerprint => {
    const f = fields(item, ["size", "sha256"]);
    check(typeof f.sha256 === "string" && /^[a-f0-9]{64}$/.test(f.sha256));
    return { size: integer(f.size, 1, Number.MAX_SAFE_INTEGER), sha256: f.sha256 };
  });
  return { edit, frame, fingerprints, trims };
}

/** Display order is the reference followed by the sources in their saved order. */
export function inspectSession(contents: string): { name: string; size: number }[] {
  const { edit, fingerprints } = parse(contents);
  return [edit.reference, ...edit.sources].map((c, i) => ({ name: c.name, size: fingerprints[i].size }));
}

function selected(files: File[], count: number) {
  check(files.length <= MAX_SOURCES + 1, "SESSION_FILES");
  const byName = new Map<string, File>();
  for (const file of files) {
    check(validName(file.name) && Number.isSafeInteger(file.size) && file.size > 0, "SESSION_FILES");
    const key = nameKey(file.name);
    check(!byName.has(key), "DUPLICATE");
    byName.set(key, file);
  }
  check(byName.size === count, "SESSION_FILES");
  return byName;
}

// Sample sequentially to bound live buffers even when many files are selected.
// This checks for accidental substitutions, not authenticity.
export async function fingerprint(file: File): Promise<Fingerprint> {
  const subtle = globalThis.crypto?.subtle;
  check(subtle, "SESSION_CRYPTO");
  const size = file.size;
  const middle = Math.floor((size - SAMPLE_BYTES) / 2);
  let bytes: ArrayBuffer;
  try {
    const sample = size <= 3 * SAMPLE_BYTES ? file : new Blob([
      file.slice(0, SAMPLE_BYTES), file.slice(middle, middle + SAMPLE_BYTES), file.slice(-SAMPLE_BYTES),
    ]);
    bytes = await sample.arrayBuffer();
  } catch {
    throw new Error("SESSION_FILES");
  }
  try {
    const digest = new Uint8Array(await subtle.digest("SHA-256", bytes));
    const sha256 = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
    return { size, sha256 };
  } catch {
    throw new Error("SESSION_CRYPTO");
  }
}

export async function saveSession(input: Edit, files: File[], frame: number, trims?: Adjustment[]): Promise<string> {
  if (Array.isArray(input?.segments)) check(input.segments.length <= MAX_SHOTS, "SESSION_LIMIT");
  const edit = checkedEdit(input, input?.portrait === true);
  const changes = trims === undefined ? undefined : checkedTrims(trims, edit);
  integer(frame, 0, edit.reference.frameCount - 1);
  const media = [edit.reference, ...edit.sources];
  const byName = selected(files, media.length);
  const fingerprints: Fingerprint[] = [];
  for (const { name } of media) {
    const file = byName.get(nameKey(name));
    check(file, "SESSION_FILES");
    fingerprints.push(await fingerprint(file));
  }
  const version = edit.portrait ? (hasCropPaths(edit) ? 4 : 3) : changes ? 2 : 1;
  const text = JSON.stringify({ format: "SpliceBack", version, edit, frame, fingerprints, trims: changes });
  checkSize(text, "SESSION_LIMIT");
  return text;
}

export async function restoreSession(contents: string, files: File[]): Promise<{
  edit: Edit; files: File[]; frame: number; trims?: Adjustment[];
}> {
  const { edit, frame, fingerprints, trims } = parse(contents);
  const media = [edit.reference, ...edit.sources];
  const byName = selected(files, media.length);
  const groups = new Map<string, File[]>();
  const key = (f: Fingerprint) => f.size + ":" + f.sha256;
  for (const file of byName.values()) {
    const k = key(await fingerprint(file));
    const group = groups.get(k) ?? [];
    group.push(file);
    groups.set(k, group);
  }

  // Reserve every same-name match first. A renamed copy must never take a
  // later clip's unchanged file merely because it came first in the picker.
  const ordered = media.map((c, i) => {
    const group = groups.get(key(fingerprints[i]));
    check(group, "SESSION_FILES");
    const index = group.findIndex(file => nameKey(file.name) === nameKey(c.name));
    return index < 0 ? null : group.splice(index, 1)[0];
  });
  const resolved = ordered.map((file, i) => {
    if (file) return file;
    const group = groups.get(key(fingerprints[i]))!;
    check(group.length, "SESSION_FILES");
    check(group.length === 1, "SESSION_AMBIGUOUS");
    return group.pop()!;
  });
  media.forEach((clip, i) => { clip.name = resolved[i].name; });
  const restored = { edit, files: resolved, frame };
  return trims ? { ...restored, trims } : restored;
}
