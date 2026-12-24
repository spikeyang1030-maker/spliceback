/** Times are zero-based video frames. All intervals are half open [start, end). */
export interface Clip {
  id: string;
  name: string;
  fps: number;
  frameCount: number;
  width: number;
  height: number;
}

/** 16 x 9 row-major, packed 8-bit RGB, one sample for every decoded frame. */
export const GRID_W = 16;
export const GRID_H = 9;
export const STRIDE = GRID_W * GRID_H * 3;
export interface Track extends Clip {
  pixels: Uint8Array;
  /** Packed changes in two local brightness gradients for timing review. */
  detail?: Uint8Array;
}
/** Sparse, bounded previews of the finished video for the timeline. */
export interface Still {
  frame: number;
  image: ImageData;
}

export interface Candidate {
  sourceId: string;
  sourceStart: number;
  /** Visual similarity from 0 to 1. This is not a calibrated probability. */
  score: number;
  /** User-selected placement. A manual edit has no measured similarity. */
  manual?: boolean;
  /** Estimated left edge of the portrait crop in source pixels, for review only. */
  cropX?: number;
  /** User-confirmed portrait crop, one source-pixel left edge per shot frame, instead of cropX. */
  cropPath?: number[];
}

export interface Segment {
  start: number;
  end: number;
  /** "kept" records an explicit choice to use the finished video. */
  status: "matched" | "ambiguous" | "missing" | "kept";
  /** Only confirmed matches have a selected take. */
  match: Candidate | null;
  /** Optional alternatives for human review, including the top result if ambiguous. */
  alternatives: Candidate[];
}

export interface Edit {
  /** Export-only cut list from a single movie. Every segment stays on the reference. */
  splitOnly?: true;
  /** For one movie, keep the segments in source order and permute their playback. */
  splitOrder?: number[];
  /** A portrait reference matched against full-width landscape originals. */
  portrait?: true;
  reference: Clip;
  sources: Clip[];
  segments: Segment[];
}
