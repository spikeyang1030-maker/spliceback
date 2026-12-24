import { GRID_H, GRID_W, STRIDE, type Track } from "./types.ts";

// A thumbnail has twelve 4 x 3 tiles. Keeping the channels separate also
// distinguishes scenes with the same luminance but different lighting.
const DIMENSIONS = 4 * 3 * 3;
const LEAF_SIZE = 24;
const SEARCH_LEAVES = 4;
const NEIGHBORS = 8;
const MAX_TIES = 24;

function describe(track: Pick<Track,"pixels">, frame: number, into: Uint8Array, offset: number) {
  for (let y = 0; y < GRID_H; y += 3) {
    for (let x = 0; x < GRID_W; x += 4) {
      const start = frame * STRIDE + (y * GRID_W + x) * 3;
      for (let channel = 0; channel < 3; channel++) {
        let total = 0;
        for (let row = 0; row < 3; row++) {
          const i = start + row * GRID_W * 3 + channel;
          total += track.pixels[i] + track.pixels[i + 3] + track.pixels[i + 6] + track.pixels[i + 9];
        }
        into[offset++] = Math.round(total / 12);
      }
    }
  }
}

type Tree = Uint32Array | { axis: number; split: number; left: Tree; right: Tree };

// Median splits bound tree depth even for long stills. Leaves are views on a
// single permutation of the frame IDs, never copies of the pixel samples.
function build(ids: Uint32Array, data: Uint8Array, dimensions: number): Tree {
  if (ids.length <= LEAF_SIZE) return ids;
  const sum = new Float64Array(dimensions);
  const squares = new Float64Array(dimensions);
  for (const id of ids) {
    const base = id * DIMENSIONS;
    for (let j = 0; j < dimensions; j++) {
      const x = data[base + j];
      sum[j] += x;
      squares[j] += x * x;
    }
  }
  let axis = 0, best = -1;
  for (let j = 0; j < dimensions; j++) {
    const variance = squares[j] - sum[j] ** 2 / ids.length;
    if (variance > best) {
      best = variance;
      axis = j;
    }
  }
  if (best > 0) ids.sort((a, b) => data[a * DIMENSIONS + axis] - data[b * DIMENSIONS + axis]);
  const middle = ids.length >>> 1;
  return {
    axis,
    split: best === 0 ? Infinity :
      (data[ids[middle - 1] * DIMENSIONS + axis] + data[ids[middle] * DIMENSIONS + axis]) / 2,
    left: build(ids.subarray(0, middle), data, dimensions),
    right: build(ids.subarray(middle), data, dimensions),
  };
}

function probe(root: Tree, data: Uint8Array, query: Uint8Array, dimensions: number, hits: Set<number>,
               skipStart: number, skipEnd: number) {
  // Best-bin-first search with a fixed budget, including on degenerate trees.
  const queue = [{ tree: root, bound: 0 }];
  const nearest: { id: number; distance: number }[] = [];
  for (let leaf = 0; leaf < SEARCH_LEAVES && queue.length; leaf++) {
    let first = 0;
    for (let i = 1; i < queue.length; i++) if (queue[i].bound < queue[first].bound) first = i;
    let { tree, bound } = queue.splice(first, 1)[0];
    while (!(tree instanceof Uint32Array)) {
      const delta = query[tree.axis] - tree.split;
      // For a completely flat partition prefer the earliest frame IDs.
      // Otherwise identical stills would always start near EOF and run out.
      queue.push({ tree: delta <= 0 ? tree.right : tree.left, bound: Math.max(bound, Math.abs(delta)) });
      tree = delta <= 0 ? tree.left : tree.right;
    }
    for (const id of tree) {
      // Discovery indexes the query file too. Exclude it before truncating
      // to the nearest few frames, including on repeated shots.
      if (id>=skipStart && id<skipEnd) continue;
      let distance = 0;
      const base = id * DIMENSIONS;
      for (let j = 0; j < dimensions; j++) distance += Math.min(24, Math.abs(query[j] - data[base + j]));
      if (nearest.length >= NEIGHBORS && nearest[NEIGHBORS - 1].distance <= distance) {
        // If all slots share the best coarse score, let the finer RGB check
        // distinguish them. One extra entry records overflow on long stills.
        if (distance === nearest[0].distance && nearest.length <= MAX_TIES) nearest.push({ id, distance });
        continue;
      }
      let pos = nearest.length;
      while (pos > 0 && nearest[pos - 1].distance > distance) pos--;
      nearest.splice(pos, 0, { id, distance });
      // A new leader ends any previous tie for first.
      if (nearest.length > NEIGHBORS) nearest.length = NEIGHBORS;
    }
  }
  const overflow = nearest.length > MAX_TIES;
  if (overflow) nearest.length = NEIGHBORS;
  for (const { id } of nearest) hits.add(id);
  return overflow;
}

export function indexFrames(sources: Track[], progress: (fraction: number) => void) {
  const count = sources.reduce((n, track) => n + track.frameCount, 0);
  const data = new Uint8Array(count * DIMENSIONS);
  const owner = new Uint32Array(count);
  const starts: number[] = [];
  const order = new Uint32Array(count);
  let id = 0;
  for (let s = 0; s < sources.length; s++) {
    starts.push(id);
    for (let frame = 0; frame < sources[s].frameCount; frame++, id++) {
      owner[id] = s;
      describe(sources[s], frame, data, id * DIMENSIONS);
    }
  }
  // Stable median sorting leaves equal descriptors in input order. Interleave
  // sources so one long still cannot occupy every tied slot by itself.
  const live = sources.map((_, s) => s);
  let written = 0;
  for (let frame = 0; live.length; frame++) {
    for (let i = live.length - 1; i >= 0; i--) {
      if (sources[live[i]].frameCount <= frame) live.splice(i, 1);
    }
    for (const s of live) order[written++] = starts[s] + frame;
  }
  progress(0.2);
  const full = build(order.slice(), data, DIMENSIONS);
  progress(0.6);
  // A second tree ignores the lower third so captions need not match.
  const upper = build(order, data, DIMENSIONS * 2 / 3);
  progress(1);
  const query = new Uint8Array(DIMENSIONS);
  return (reference: Pick<Track,"pixels">, frame: number, skip?:number) => {
    const start = skip===undefined ? count : starts[skip];
    const end = skip===undefined ? count : start+sources[skip].frameCount;
    describe(reference, frame, query, 0);
    const hits = new Set<number>();
    const fullOverflow = probe(full, data, query, DIMENSIONS, hits, start, end);
    const fullCount = hits.size;
    const upperOverflow = probe(upper, data, query, DIMENSIONS * 2 / 3, hits, start, end);
    // The first fullCount entries have full-image support, even if the
    // upper two thirds are static and exhaust the second tree's budget.
    return Array.from(hits, (id, i) => ({
      source: owner[id], frame: id - starts[owner[id]],
      overflow: fullOverflow || (i >= fullCount && upperOverflow),
    }));
  };
}
