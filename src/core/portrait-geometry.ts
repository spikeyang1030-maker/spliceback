/** Full-height portrait extraction, rounded down to an even source width. */
export function cropWidth(height: number): number {
  return 2 * Math.floor(height * 9 / 32);
}

export function isPortrait(width: number, height: number): boolean {
  return width > 0 && width * 16 === height * 9;
}

export function isWide(width: number, height: number): boolean {
  return cropWidth(height) > 0 && width * 9 === height * 16;
}

export function isUhd({width,height}: {width:number, height:number}): boolean {
  return width === 3840 && height === 2160;
}
