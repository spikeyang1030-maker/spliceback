import { MAX_FRAMES, MAX_SOURCES, validateEdit } from "./timing.ts";
import { MAX_ALTERNATIVES } from "./review.ts";
import type { Candidate, Clip, Edit, Segment } from "./types.ts";

export const MAX_SESSION_BYTES = 4 * 1024 * 1024;
const MAX_SHOTS = 10_000;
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

function candidate(value: unknown): Candidate {
  const keys = ["sourceId", "sourceStart", "score"];
  if (value && typeof value === "object" && Object.hasOwn(value, "manual")) keys.push("manual");
  const c = fields(value, keys);
  check(typeof c.score === "number" && c.score >= 0 && c.score <= 1);
  const result: Candidate = { sourceId: id(c.sourceId), sourceStart: integer(c.sourceStart, 0), score: c.score };
  if (Object.hasOwn(c, "manual")) {
    check(typeof c.manual === "boolean");
    result.manual = c.manual;
  }
  return result;
}

function segment(value: unknown): Segment {
  const s = fields(value, ["start", "end", "status", "match", "alternatives"]);
  check(s.status === "matched" || s.status === "missing" || s.status === "ambiguous" || s.status === "kept");
  check(Array.isArray(s.alternatives) && s.alternatives.length <= MAX_ALTERNATIVES);
  return {
    start: integer(s.start, 0), end: integer(s.end, 1), status: s.status,
    match: s.match === null ? null : candidate(s.match),
    alternatives: s.alternatives.map(candidate),
  };
}

function checkedEdit(value: unknown): Edit {
  const e = fields(value, ["reference", "sources", "segments"]);
  check(Array.isArray(e.sources) && e.sources.length >= 1 && e.sources.length <= MAX_SOURCES);
  check(Array.isArray(e.segments) && e.segments.length >= 1 && e.segments.length <= MAX_SHOTS);
  const edit: Edit = { reference: clip(e.reference), sources: e.sources.map(clip), segments: e.segments.map(segment) };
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

function checkSize(text: string, code = "SESSION") {
  check(text.length <= MAX_SESSION_BYTES && new TextEncoder().encode(text).length <= MAX_SESSION_BYTES, code);
}

// Avoid allocating millions of nested/empty arrays before the schema checks.
// JSON.parse still handles syntax. The deepest field is a shot alternative.
function checkStructure(text: string) {
  let depth = 0, quoted = false;
  let containers = 5 + 2 * (MAX_SOURCES + 1) + MAX_SHOTS * (3 + MAX_ALTERNATIVES);
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted && ch === "\\") i++;
    else if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === "[" || ch === "{")) {
      depth++;
      containers--;
      check(depth <= 6 && containers >= 0);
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
  const p = fields(data, ["format", "version", "edit", "frame", "fingerprints"]);
  check(p.format === "SpliceBack" && p.version === 1);
  const edit = checkedEdit(p.edit);
  const frame = integer(p.frame, 0, edit.reference.frameCount - 1);
  check(Array.isArray(p.fingerprints) && p.fingerprints.length === 1 + edit.sources.length);
  const fingerprints = p.fingerprints.map((item): Fingerprint => {
    const f = fields(item, ["size", "sha256"]);
    check(typeof f.sha256 === "string" && /^[a-f0-9]{64}$/.test(f.sha256));
    return { size: integer(f.size, 1, Number.MAX_SAFE_INTEGER), sha256: f.sha256 };
  });
  return { edit, frame, fingerprints };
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
async function fingerprint(file: File): Promise<Fingerprint> {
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

export async function saveSession(input: Edit, files: File[], frame: number): Promise<string> {
  if (Array.isArray(input?.segments)) check(input.segments.length <= MAX_SHOTS, "SESSION_LIMIT");
  const edit = checkedEdit(input);
  integer(frame, 0, edit.reference.frameCount - 1);
  const media = [edit.reference, ...edit.sources];
  const byName = selected(files, media.length);
  const fingerprints: Fingerprint[] = [];
  for (const { name } of media) {
    const file = byName.get(nameKey(name));
    check(file, "SESSION_FILES");
    fingerprints.push(await fingerprint(file));
  }
  const text = JSON.stringify({ format: "SpliceBack", version: 1, edit, frame, fingerprints });
  checkSize(text, "SESSION_LIMIT");
  return text;
}

export async function restoreSession(contents: string, files: File[]): Promise<{ edit: Edit; files: File[]; frame: number }> {
  const { edit, frame, fingerprints } = parse(contents);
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
  return { edit, files: resolved, frame };
}
