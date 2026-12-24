import { indexFrames } from "./frame-index.ts";
import { cropWidth } from "./portrait-geometry.ts";
import { GRID_H, GRID_W, STRIDE, type Clip, type Track } from "./types.ts";
import { DETAIL_STRIDE } from "./detail.ts";

/** A full-width picture compressed vertically to the same 12 rows per
 * grid cell as ordinary recovery. Keep four column sums per strip so that
 * extra horizontal windows cost no extra decodes or canvas readbacks. */
export const STRIP_HEIGHT = GRID_H * 12;
export const SAMPLE_STEP = 6;
const limits = (v: number) => Math.max(-7, Math.min(7, Math.round(2*v))) + 7;

export interface View extends Track {
  original: string;
  cropX: number;
  detail: Uint8Array;
  previous: Float32Array;
}

export function createView(clip:Clip, cropX:number): View {
  return {
    ...clip, id:clip.id + "/" + cropX, original:clip.id, cropX,
    pixels:new Uint8Array(STRIDE*clip.frameCount),
    detail:new Uint8Array(DETAIL_STRIDE*clip.frameCount),
    previous:new Float32Array(2*DETAIL_STRIDE),
  };
}

export class Strips {
  readonly width: number;
  readonly travel: number;
  private readonly scale: number;
  private readonly step: number;
  private readonly prefix: Int32Array;
  constructor(clip: Pick<Clip,"width"|"height">) {
    this.width = Math.min(1280, clip.width);
    this.travel = clip.width - cropWidth(clip.height);
    this.scale = this.width / clip.width;
    this.step = cropWidth(clip.height) * this.scale / GRID_W;
    this.prefix = new Int32Array(GRID_H * 4 * (this.width+1));
  }

  read(rgba: Uint8ClampedArray) {
    const width = this.width, sums = this.prefix;
    if (rgba.length !== width*STRIP_HEIGHT*4) throw new RangeError("Invalid sample");
    for (let row=0; row<GRID_H; row++) {
      let p = row*(width+1)*4;
      for (let x=0; x<width; x++,p+=4) {
        let r=0, g=0, b=0, v=0;
        for (let i=0,z=(row*12*width+x)*4; i<12; i++,z+=width*4) {
          r+=rgba[z];
          g+=rgba[z+1];
          b+=rgba[z+2];
          const y = (77*rgba[z]+150*rgba[z+1]+29*rgba[z+2]+128) >> 8;
          v += i<6 ? y : -y;
        }
        sums[p+4]=sums[p]+r;
        sums[p+5]=sums[p+1]+g;
        sums[p+6]=sums[p+2]+b;
        sums[p+7]=sums[p+3]+v;
      }
    }
  }

  /** Integrate fractional edge columns. An optional motion state compares
   * the two halves of each cell with the same window in the previous frame. */
  project(x: number, pixels: Uint8Array, frame=0, view?: View) {
    const sums=this.prefix, step=this.step;
    const start=x*this.scale;
    let out=frame*STRIDE, cell=0;
    for (let row=0; row<GRID_H; row++) {
      const a=4*row*(this.width+1);
      for (let col=0; col<GRID_W; col++,cell++) {
        const lo=start+step*col, hi=Math.min(this.width,lo+step), mid=lo+step*.5;
        const i=a+4*Math.floor(lo), j=a+4*Math.floor(hi), k=a+4*Math.floor(mid);
        const lf=lo%1, hf=hi%1, mf=mid%1;
        let h=0;
        for (let c=0; c<(view?4:3); c++) {
          const l=sums[i+c]+(lf ? (sums[i+c+4]-sums[i+c])*lf : 0);
          const r=sums[j+c]+(hf ? (sums[j+c+4]-sums[j+c])*hf : 0);
          if (c!==3) {
            pixels[out++]=Math.round((r-l)/(step*12));
            if (view) {
              const middle=sums[k+c]+(sums[k+4+c]-sums[k+c])*mf;
              h+=(2*middle-l-r)*(c===0?77:c===1?150:29);
            }
          } else if (view) {
            h/=step*6*256;
            const v=(r-l)/(step*6);
            const prev=view.previous;
            view.detail[frame*DETAIL_STRIDE+cell]=limits(h-prev[cell*2]) | (limits(v-prev[cell*2+1])<<4);
            prev[cell*2]=h;
            prev[cell*2+1]=v;
          }
        }
      }
    }
  }
}

// Compare a projected take with a frame in the finished video.
// Cap outliers and stop as soon as this placement cannot win.
function loss(pixels: Uint8Array, ref: Track, t: number, limit: number) {
  let sum=0;
  for (let i=0,j=t*STRIDE; i<STRIDE; i+=3) {
    const d=Math.abs(pixels[i]-ref.pixels[j+i])+Math.abs(pixels[i+1]-ref.pixels[j+i+1])+
      Math.abs(pixels[i+2]-ref.pixels[j+i+2]);
    sum+=Math.min(60,d);
    if (sum>limit*STRIDE) return Infinity;
  }
  return sum/STRIDE;
}

/** Look up windows in an index of the *edit*. Each part of the edit gets a
 * vote, even when one take was used repeatedly with different framing. */
export class CropSearch {
  private readonly ref: Track;
  private readonly nearest: ReturnType<typeof indexFrames>;
  private readonly query = {pixels:new Uint8Array(STRIDE)};
  private readonly x: Int32Array;
  private readonly errors: Float64Array;
  constructor(ref: Track) {
    this.ref=ref;
    this.nearest=indexFrames([ref],()=>{});
    this.x=new Int32Array(ref.frameCount);
    this.errors=new Float64Array(ref.frameCount);
    this.reset();
  }

  reset() {
    this.x.fill(-1);
    this.errors.fill(6);
  }

  sample(strips:Strips) {
    const {travel}=strips;
    const gap=Math.max(1,Math.round(travel/73));
    const radius=Math.ceil(gap*2/3);
    const {ref,query,errors}=this;
    const pixels=query.pixels;
    const hits=new Map<number,number>();
    for (let x=0;;x=Math.min(x+gap,travel)) {
      strips.project(x,pixels);
      for (const {frame:t} of this.nearest(query,0)) {
        const d=loss(pixels,ref,t,errors[t]);
        if (d<errors[t]) {
          errors[t]=d;
          this.x[t]=x;
          hits.set(t,x);
        }
      }
      if (x===travel) break;
    }
    // On a pan, shifting the crop can mimic a timing error. Refine the
    // position against nearby times as well as the nearest RGB frame.
    for (const [t,x] of hits) {
      for (let i=Math.max(0,x-radius); i<=Math.min(travel,x+radius); i++) {
        strips.project(i,pixels);
        for (let u=Math.max(0,t-3); u<=Math.min(t+3,ref.frameCount-1); u++) {
          const d=loss(pixels,ref,u,errors[t]);
          if (d<errors[t]) {
            errors[t]=d;
            this.x[t]=i;
          }
        }
      }
    }
  }

  positions(travel:number) {
    const votes: {x:number,weight:number}[]=[];
    for (let i=0;i<this.ref.frameCount;i+=8) {
      let best=i;
      for (let j=i+1;j<Math.min(i+8,this.ref.frameCount);j++) {
        if (this.errors[j]<this.errors[best]) best=j;
      }
      const d=this.errors[best];
      if (d<4.5) votes.push({x:this.x[best],weight:1/(1+d*d)});
    }
    const radius=Math.max(1,Math.round(travel/175));
    const scores=new Float64Array(travel+1);
    const selected:number[]=[];
    while (selected.length<16) {
      scores.fill(0);
      for (const {x,weight} of votes) {
        if (selected.some(s=>Math.abs(x-s)<=radius*2)) continue;
        for (let k=Math.max(0,x-radius);k<=Math.min(travel,x+radius);k++) {
          scores[k]+=weight*(1-Math.abs(k-x)/(radius+1));
        }
      }
      let peak=0;
      for (let k=1;k<=travel;k++) if (scores[k]>scores[peak]) peak=k;
      if (scores[peak]<.09) break;
      selected.push(peak);
    }
    return selected;
  }
}
