import type { MotionGrid } from "./motion-grid.ts";

// Every fourth reference frame is compared to every source time. A cell
// stores how well the best crop fits, not where that crop was. Finding the
// same diagonal in successive windows suggests a take and a time offset.
const STRIDE = 4;
const WINDOW = 6;
const PATCHES = 32;
type Frame = Uint8Array;
type Takes = ReadonlyMap<string, Frame[]>;
type Vote = {sourceId: string, offset: number};
type Table = {sourceId: string, frames: Frame[], costs: Uint16Array};

/** Four horizontal bands, eight patches per band. Use running sums to
 * evaluate all possible windows on the coarse grid in one pass. */
function describe(grid: MotionGrid, frame: Frame, width: number, sums: Uint32Array, out: Uint8Array) {
  const step = grid.probeStep, size = step * 4;
  for (let band = 0; band < 4; band++) {
    const y = Math.floor((band + .5) * grid.rows / 4) * width;
    for (let x = 0; x < width; x++) sums[x+1] = sums[x] + frame[y-width+x] + frame[y+x] + frame[y+width+x];
    for (let j = 0; j < 8; j++) {
      const start = Math.floor((j + .5) * grid.crop / 8) - size/2;
      for (let i = band * 8 + j, x = start; i < out.length; i += PATCHES, x += step) {
        out[i] = Math.round((sums[x+size] - sums[x]) / (3*size));
      }
    }
  }
}

function score(grid: MotionGrid, query: Uint8Array, patches: Uint8Array, ref: Frame, src: Frame, cap: number) {
  let min = 8 * PATCHES, peak = -1;
  for (let i = 0; i < patches.length && min > 0; i += PATCHES) {
    let sum = 0;
    for (let j = 0; j < PATCHES; j++) {
      sum += Math.abs(query[j] - patches[i+j]);
      if (sum >= min) break;
    }
    if (sum < min) { min = sum; peak = i * grid.probeStep / PATCHES; }
  }
  if (peak < 0) return cap;
  // Patch averages alone can favor a neighboring time. Check fine detail
  // around the coarse winner before accumulating evidence across frames.
  let cost = cap;
  for (let x = Math.max(0,peak-grid.probeStep); x <= Math.min(grid.travel,peak+grid.probeStep); x++) {
    let sum = 0;
    for (let y = 1; y < grid.rows; y += 2) {
      const r = y * grid.crop, s = y * grid.width + x;
      for (let c = 8; c < grid.crop - 2; c += 16) sum += Math.abs(ref[r+c] - src[s+c]);
      if (sum >= cost) break;
    }
    cost = Math.min(cost, sum);
  }
  return cost;
}

export function motionProbes(grid: MotionGrid, ref: Frame[], takes: Takes, skip: Uint8Array,
                             progress: (value: number) => void) {
  const count = Math.ceil(ref.length / STRIDE);
  const pixels = grid.rows / 2 * Math.ceil((grid.crop - 10) / 16);
  const sums = new Uint32Array(grid.width+1);
  const patches = new Uint8Array(PATCHES * (1+grid.travel/grid.probeStep));
  const queries = Array.from({length:count}, (_, i) => {
    if (skip[i*STRIDE]) return null;
    const query = new Uint8Array(PATCHES);
    describe(grid,ref[i*STRIDE],grid.crop,sums,query);
    return query;
  });
  const total = Array.from(takes.values()).reduce((n,f) => n+f.length,0);
  let seen = 0;
  const tables: Table[] = [];
  for (const [sourceId,frames] of takes) {
    const costs = new Uint16Array(frames.length * count);
    for (const [t,src] of frames.entries()) {
      if (seen++ % 24 === 0) progress((seen-1)/total);
      describe(grid,src,grid.width,sums,patches);
      for (let i = 0; i < count; i++) {
        const query = queries[i];
        costs[i*frames.length+t] = query ? score(grid,query,patches,ref[i*STRIDE],src,pixels*8) : pixels*8;
      }
    }
    tables.push({sourceId,frames,costs});
  }

  function seeds() {
    const found: Vote[] = [];
    let last: Vote | null = null;
    for (let i = 0; i + WINDOW <= count; i++) {
      const span = (WINDOW-1)*STRIDE;
      if (skip.subarray(i*STRIDE,i*STRIDE+span+1).includes(1)) {
        last = null;
        continue;
      }
      let min = pixels * 4 * WINDOW, vote: Vote | null = null;
      for (const {sourceId,frames,costs} of tables) {
        const n = frames.length;
        for (let t = 0; t + span < n; t++) {
          let sum = 0;
          for (let j = 0; j < WINDOW; j++) sum += costs[(i+j)*n+t+j*STRIDE];
          if (sum < min) { min = sum; vote = {sourceId, offset:t-i*STRIDE}; }
          else if (sum === min) vote = null;
        }
      }
      if (vote && last && last.sourceId === vote.sourceId && last.offset === vote.offset) found.push(vote);
      last = vote;
    }
    return found;
  }

  // A duplicate may be shifted horizontally or appear in the same file
  // at a different time. Screen all in-points with their own best crop on
  // each probe. Use full profiles for the final check instead of rejecting on a sparse score.
  function rivals(start:number, end:number, selected:string, sourceStart:number) {
    const from = Math.ceil(start/STRIDE), to = Math.ceil(end/STRIDE);
    const size = end-start;
    function cost(table:Table, first:number, limit=Infinity) {
      let sum = 0;
      for (let j = from; j < to; j++) {
        sum += table.costs[j*table.frames.length + first+j*STRIDE-start];
        if (sum > limit) break;
      }
      return sum;
    }
    const chosen = tables.find(t=>t.sourceId===selected)!;
    const limit = cost(chosen,sourceStart)*1.25 + pixels*(to-from)*1.5;
    const rivals: {frames:Frame[], first:number, otherFile:boolean}[] = [];
    for (const table of tables) {
      for (let t = 0; t+size<=table.frames.length; t++) {
        if (table === chosen && Math.abs(t-sourceStart)<=2) continue;
        if (cost(table,t,limit)<=limit) {
          rivals.push({frames:table.frames, first:t, otherFile:table!==chosen});
        }
      }
    }
    return rivals;
  }
  return {seeds, rivals};
}
