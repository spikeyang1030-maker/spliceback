import { cropWidth, isPortrait, isWide } from "./portrait-geometry.ts";
import { MAX_ALTERNATIVES, needsReview } from "./review.ts";
import { MAX_SHOTS, nameKey, validName } from "./session.ts";
import { MAX_FRAMES, MAX_SOURCES, validateEdit } from "./timing.ts";
import type { Candidate, Clip, Edit, Segment } from "./types.ts";

export interface Offer {
  start: number;
  end: number;
  /** Still in the new scan's ID space until the user accepts it. */
  match: Candidate;
}

function sameFile(a: Clip, b: Clip) {
  return a.name === b.name && a.fps === b.fps && a.frameCount === b.frameCount &&
    a.width === b.width && a.height === b.height;
}

function checkScan(edit: Edit) {
  const { reference, sources, segments } = edit;
  if (edit.portrait !== true || !isPortrait(reference.width, reference.height)) throw new Error("PORTRAIT");
  if (!sources.length || sources.length > MAX_SOURCES) throw new Error("COUNT");
  validateEdit(edit);
  const limits = new Map<string, number>();
  for (const clip of [reference, ...sources]) {
    if (!validName(clip.name)) throw new Error("NAME");
    if (typeof clip.id !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(clip.id)) throw new Error("DATA");
    if (clip.frameCount < 3) throw new Error("SHORT");
    if (clip === reference) continue;
    if (!isWide(clip.width, clip.height)) throw new Error("WIDE");
    limits.set(clip.id, clip.width - cropWidth(clip.height));
  }
  for (const shot of segments) {
    if (shot.alternatives.length > MAX_ALTERNATIVES) throw new Error("SESSION_LIMIT");
    for (const c of shot.match ? [shot.match, ...shot.alternatives] : shot.alternatives) {
      if (c.cropX !== undefined && (!Number.isInteger(c.cropX) || c.cropX < 0 ||
          c.cropX > limits.get(c.sourceId)!)) throw new Error("DATA");
    }
  }
}

/** Reuse only files from the open project. Worker IDs may restart at s1. */
function checkPair(current: Edit, fresh: Edit, reuse: boolean) {
  checkScan(current);
  checkScan(fresh);
  if (current.reference.fps !== fresh.reference.fps) throw new Error("MIXED");
  if (!sameFile(current.reference, fresh.reference)) throw new Error("SESSION_FILES");
  if (reuse) {
    const existing = new Map(current.sources.map(s => [s.name, s]));
    for (const source of fresh.sources) {
      const old = existing.get(source.name);
      if (!old || !sameFile(old, source)) throw new Error("SESSION_FILES");
    }
  }
  const media = [current.reference, ...current.sources, ...(reuse ? [] : fresh.sources)];
  if (media.length > MAX_SOURCES + 1) throw new Error("COUNT");
  if (new Set(media.map(c => nameKey(c.name))).size !== media.length) throw new Error("DUPLICATE");
  if (media.reduce((sum, c) => sum + c.frameCount, 0) > MAX_FRAMES) throw new Error("LIMIT");
}

function shifted(candidate: Candidate, frames: number): Candidate {
  return { ...candidate, sourceStart: candidate.sourceStart + frames };
}

/** Intersect two ordered timelines. Every old cut remains a decision boundary. */
export function proposeAdditions(current: Edit, fresh: Edit, reuse = false): Offer[] {
  checkPair(current, fresh, reuse);
  const offers: Offer[] = [];
  let i = 0, j = 0;
  while (i < current.segments.length && j < fresh.segments.length) {
    const old = current.segments[i], next = fresh.segments[j];
    if (needsReview(old) && next.match && !next.match.manual) {
      const start = Math.max(old.start, next.start);
      offers.push({ start, end: Math.min(old.end, next.end), match: shifted(next.match, start - next.start) });
    }
    if (old.end <= next.end) i++;
    if (next.end <= old.end) j++;
  }
  return offers;
}

/** Apply zero-based offer indices. A rejected offer never creates a new cut. */
export function applyAdditions(current: Edit, fresh: Edit, selected: ReadonlySet<number>,
                               reuse = false, reserved: Iterable<string> = []): Edit {
  const offers = proposeAdditions(current, fresh, reuse).filter((_, i) => selected.has(i));
  if (offers.length !== selected.size) throw new Error("DATA");
  if (!offers.length) return current;

  const sources = current.sources.slice();
  const ids = new Map<string, string>();
  const needed = new Set(offers.map(o => o.match.sourceId));
  // Also reserve IDs still in undo history. A different file must never
  // inherit a previous take's trims when one revision replaces another.
  const occupied = new Set([current.reference.id, ...sources.map(s => s.id)]);
  if (!reuse) for (const id of reserved) occupied.add(id);
  let serial = 1;
  for (const source of fresh.sources) {
    if (!needed.has(source.id)) continue;
    if (reuse) {
      ids.set(source.id, sources.find(s => s.name === source.name)!.id);
      continue;
    }
    let id = source.id;
    if (occupied.has(id)) {
      do { id = "s" + serial++; } while (occupied.has(id) || needed.has(id));
    }
    ids.set(source.id, id);
    sources.push({ ...source, id });
  }

  const segments: Segment[] = [];
  let i = 0;
  for (const old of current.segments) {
    if (i === offers.length || offers[i].start >= old.end) {
      segments.push(old);
      continue;
    }
    let start = old.start;
    function append(end: number, match: Candidate | null) {
      if (start === end) return;
      if (segments.length >= MAX_SHOTS) throw new Error("SESSION_LIMIT");
      const alternatives = old.alternatives.map(c => shifted(c, start - old.start))
        .filter(c => !match || c.sourceId !== match.sourceId || c.sourceStart !== match.sourceStart);
      segments.push({ start, end, match, alternatives, status: match ? "matched" : old.status });
      start = end;
    }
    while (i < offers.length && offers[i].start < old.end) {
      const offer = offers[i++];
      append(offer.start, null);
      append(offer.end, { ...offer.match, sourceId: ids.get(offer.match.sourceId)! });
    }
    append(old.end, null);
  }
  if (segments.length > MAX_SHOTS) throw new Error("SESSION_LIMIT");
  const edit = { ...current, sources, segments };
  validateEdit(edit);
  return edit;
}
