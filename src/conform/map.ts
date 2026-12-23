import type { Edit } from "../core/types.ts";

/** The two rows have independent time scales. Every retained source range
 * connects to its position on the shorter audio timeline. */
export function drawMap(canvas: HTMLCanvasElement, edit: Edit, peaks: Float32Array,
                        selected: number, frame: number) {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  const density = Math.min(2,devicePixelRatio);
  const width = Math.floor(density*w), height = Math.floor(density*h);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const g = canvas.getContext("2d")!;
  g.setTransform(density,0,0,density,0,0);
  g.clearRect(0,0,w,h);
  const {segments,sources:[camera],reference} = edit;
  const source = w / camera.frameCount;
  const out = w / reference.frameCount;
  const top = 42, bottom = h-53;
  g.fillStyle="#2a313a";
  g.fillRect(0,4,w,top-4);
  g.strokeStyle="#454d58";
  g.beginPath();
  for(let x=0;x<w;x+=9) {
    const dx=Math.min(w-x,22);
    g.moveTo(x,top);
    g.lineTo(x+dx,top-dx*1.6);
  }
  g.stroke();
  const color = (i:number)=> i===selected ? "#baff93" : ["#86c8fb","#b7a6fa","#78dcca","#ffbf7b"][i%4];
  const many = segments.length>350;
  function paint(i:number) {
    const s=segments[i], x=s.start*out, width=(s.end-s.start)*out;
    const ink = s.match ? color(i) : "#f2a77c";
    if (s.match) {
      const a=s.match.sourceStart*source, b=a+(s.end-s.start)*source;
      g.fillStyle=ink;
      g.globalAlpha=i===selected ? .95 : .64;
      g.fillRect(a,4,Math.max(.75,b-a-1),top-4);
      if(b-a>35) {
        g.globalAlpha=1;
        g.font="600 12px Consolas, monospace";
        g.textAlign="center";
        g.fillStyle="#112027";
        g.fillText(String(i+1).padStart(2,"0"),(a+b)/2,27);
      }
      if (!many || i===selected) {
        g.globalAlpha=i===selected?.32:.17;
        g.fillStyle=ink;
        g.beginPath();
        g.moveTo(a,top); g.lineTo(b,top); g.lineTo(x+width,bottom); g.lineTo(x,bottom);
        g.closePath(); g.fill();
      }
    }
    g.globalAlpha=i===selected?.34:.15;
    g.fillStyle=ink;
    g.fillRect(x,bottom,Math.max(.75,width-1),h-bottom-4);
    if(i===selected || !s.match) {
      g.globalAlpha=.96;
      g.strokeStyle=ink;
      g.strokeRect(x+.5,bottom+.5,Math.max(0,width-2),h-bottom-5);
    }
    g.globalAlpha=1;
  }
  for(let i=0;i<segments.length;i++) if(i!==selected) paint(i);
  paint(selected);
  let index=0;
  const scale=Math.max(.001,...peaks);
  for(let x=0;x<w;x+=2) {
    while(index<segments.length-1 && segments[index].end*out<=x) index++;
    let peak=0;
    for(let j=Math.floor(x*peaks.length/w); j<Math.min(peaks.length,(x+2)*peaks.length/w); j++) {
      peak=Math.max(peak,peaks[j]);
    }
    const amp=1+19*Math.sqrt(peak/scale);
    g.fillStyle=segments[index].match ? color(index) : "#f2a77c";
    g.fillRect(x,bottom+24-amp,1.3,amp*2);
  }
  const needle=(x:number, y:number, length:number)=>{
    x=Math.max(1,Math.min(w-1,x));
    g.fillStyle="#fff";
    g.fillRect(x-1,y,2,length);
    g.beginPath(); g.moveTo(x-5,y);g.lineTo(x+5,y);g.lineTo(x,y+7);g.fill();
  };
  needle(frame*out,bottom-4,h-bottom+4);
  const s=segments[selected];
  if(s.match) needle((s.match.sourceStart+frame-s.start)*source,0,top);
}
