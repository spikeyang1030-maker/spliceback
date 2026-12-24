import { cropWidth } from "./portrait-geometry.ts";

// Ignore four columns near each exposed edge when comparing profiles.
export const MARGIN = 4;

/** Keep the native horizontal sampling. A one-pixel shift can otherwise
 * be closer to an adjacent source frame than to the right one. Both grids
 * use 23,040 bytes per source frame and 7,272 per reference frame. */
export function motionGrid(width: number) {
  if (width !== 1280 && width !== 1920) throw new Error("MOTION_FORMAT");
  const rows = width === 1920 ? 12 : 18;
  const crop = cropWidth(width * 9 / 16);
  return {
    width, rows, crop, travel: width - crop, area: rows * (crop - 2*MARGIN),
    // Both strides divide the available travel, including the right edge.
    probeStep: width === 1920 ? 6 : 4,
    scanStep: width === 1920 ? 3 : 4,
    panRadius: width === 1920 ? 9 : 6,
    bands: width === 1920 ? 3 : 1,
  };
}

export type MotionGrid = ReturnType<typeof motionGrid>;
