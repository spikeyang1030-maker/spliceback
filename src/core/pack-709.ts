/** Pack an even, centered RGB rectangle onto a studio-range BT.709 I420 frame.
 * The portrait canvas is full-range RGB. Feeding it directly to an encoder
 * alongside limited-range YUV takes can turn video black (Y=16) into Y=0.
 * Work in 2x2 blocks so both chroma planes stay aligned with the black bars.
 */
export function pack709(rgba: Uint8ClampedArray, width: number, height: number, canvasWidth: number) {
  const left = (canvasWidth-width)/2;
  if (left<0 || left%2 || width%2 || height%2 || width<2 || height<2 || rgba.length!==width*height*4) {
    throw new Error("RENDER_SIZE");
  }
  const luma = canvasWidth*height;
  const out = new Uint8Array(luma*3/2);
  if (left) {
    out.fill(16,0,luma);
    out.fill(128,luma);
  }
  // BT.709 Y' = .2126 R' + .7152 G' + .0722 B'. Scale into [16,235].
  // The Cb and Cr coefficients below include the 1/4 box average.
  const scale=219/255, chroma=224/(4*255);
  for (let y=0; y<height; y+=2) {
    let dst=y*canvasWidth+left;
    let uv=luma+(y/2)*(canvasWidth/2)+left/2;
    for (let x=0; x<width; x+=2, dst+=2, uv++) {
      let sumY=0, sumB=0, sumR=0;
      for (let j=0; j<2; j++) {
        let i=((y+j)*width+x)*4;
        for (let k=0; k<2; k++,i+=4) {
          const r=rgba[i], g=rgba[i+1], b=rgba[i+2];
          const level=.2126*r+.7152*g+.0722*b;
          out[dst+j*canvasWidth+k]=16+Math.round(scale*level);
          sumY+=level;
          sumB+=b;
          sumR+=r;
        }
      }
      out[uv]=128+Math.round(chroma*(sumB-sumY)/(2*(1-.0722)));
      out[uv+luma/4]=128+Math.round(chroma*(sumR-sumY)/(2*(1-.2126)));
    }
  }
  return out;
}
