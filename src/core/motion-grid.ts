import { cropWidth } from "./portrait-geometry.ts";

// Ignore four columns near each exposed edge when comparing profiles.
export const MARGIN = 4;

// Keep native columns even for UHD. A one-pixel shift can otherwise
// look closer to an adjacent frame. Each probe stride divides the full
// travel, so the patch table ends with a complete right-edge descriptor.
const profiles = [
  {width:1280, rows:18, probeStep:4, scanStep:4, panRadius:6, bands:1},
  {width:1920, rows:12, probeStep:6, scanStep:3, panRadius:9, bands:3},
  {width:3840, rows:10, probeStep:13, scanStep:6, panRadius:18, bands:5},
];

export function supportsMotionWidth(width: number) {
  return profiles.some(p => p.width === width);
}

export function motionGrid(width: number) {
  const profile = profiles.find(p => p.width === width);
  if (!profile) throw new Error("MOTION_FORMAT");
  const crop = cropWidth(width * 9 / 16);
  return {...profile, crop, travel:width - crop, area:profile.rows * (crop - 2*MARGIN)};
}

export type MotionGrid = ReturnType<typeof motionGrid>;
