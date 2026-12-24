// Local Chrome and Edge tests of unlabelled H.264 selected
// the matrix by picture height before rotation. The sample decoder instead
// fills in missing metadata with BT.709. Never override explicit colour tags.
export function sourceColor(codec: string | null, height: number, color: VideoColorSpaceInit) {
  const assume601 = codec === "avc" && height > 0 && height < 720 &&
    !color.matrix && !color.primaries && !color.transfer && !color.fullRange;
  const fallback = assume601 ? "smpte170m" : "bt709";
  const matrix = color.matrix ?? fallback;
  const primaries = color.primaries ?? fallback;
  const transfer = color.transfer ?? fallback;
  const supported = (matrix === "bt709" || matrix === "smpte170m" || matrix === "bt470bg") &&
    (primaries === "bt709" || primaries === "smpte170m") &&
    (transfer === "bt709" || transfer === "smpte170m");
  // Out-of-scope transfers (e.g. PQ) must not trigger an SDR conversion.
  const profile = supported ? [matrix,primaries,!!color.fullRange].join("/") : null;
  return {assume601,profile};
}

// NTSC (SMPTE 170M) and BT.709 use different chromaticities. Change the
// basis in linear light for mixed clips. The matrix is inverse(M709) x M170,
// where each column of M maps one primary to XYZ under a D65 white point.
// ITU-R BT.2380-1, colour primaries 1 and 6. Both use the BT.709 curve.
const linear = Float64Array.from({length:256}, (_, i) => {
  const v = i/255;
  return v < .081 ? v/4.5 : ((v+.099)/1.099)**(1/.45);
});
const steps = 16384;
const encoded = Uint8ClampedArray.from({length:steps+1}, (_, i) => {
  const v = i/steps;
  return 255*(v < .018 ? 4.5*v : 1.099*v**.45-.099);
});

export function convert170To709(pixels: Uint8ClampedArray) {
  for (let i=0; i<pixels.length; i+=4) {
    const r=linear[pixels[i]], g=linear[pixels[i+1]], b=linear[pixels[i+2]];
    pixels[i]   = encoded[Math.round(steps*(.93954206*r+.05018136*g+.01027658*b))];
    pixels[i+1] = encoded[Math.round(steps*(.01777222*r+.96579286*g+.01643492*b))];
    pixels[i+2] = encoded[Math.round(steps*Math.max(0,Math.min(1,-.00162160*r-.00436975*g+1.00599135*b)))];
  }
}
