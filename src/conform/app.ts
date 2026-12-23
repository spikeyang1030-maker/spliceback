import {zipSync} from "fflate";
import {button,dialog,el,explain,input,save,show,t,translateLabels,video,write} from "../view.ts";
import {toAudioMlt} from "../core/export.ts";
import {assign,replace,splitAt} from "../core/review.ts";
import {validateEdit} from "../core/timing.ts";
import type { Edit, Segment } from "../core/types.ts";
import {drawMap} from "./map.ts";

declare const AUDIO_WORKER:string;
declare const MEDIA_LICENSE:string;
declare const EXAMPLE:{name:string; data:string}[];
const monitor=video("screen"), audio=el<HTMLAudioElement>("mix"), seek=input("seek");
const map=el<HTMLCanvasElement>("diagram");
const rows=el("rows");
let edit: Edit | undefined;
let peaks: Float32Array = new Float32Array(0);
let active=-1, frame=0, animation=0, isDemo=false;
let initial: Edit | undefined;
let worker: Worker | undefined;
let lastProblem="";
const history: Edit[]=[];

function seconds(value:number) {
  const n=Math.round(value*100);
  return String(Math.floor(n/6000)).padStart(2,"0")+":"+String(Math.floor(n/100)%60).padStart(2,"0")+
    "."+String(n%100).padStart(2,"0");
}

function labelProblem() {
  const errors:Record<string,string>={
    AUDIO_LIMIT:t("Use recordings up to one hour each.","请使用时长各不超过一小时的文件。"),
    AUDIO_VIDEO:t("Choose an MP4 or MOV with video.","请选择包含画面的 MP4 或 MOV。"),
    AUDIO_TRACK:t("The video needs one mono or stereo AAC-LC track.","录像须带一条单声道或双声道 AAC-LC 原声。"),
    AUDIO_MIX:t("Use a mono or stereo MP3 or PCM WAV mix.","成品音频须为单声道或双声道 MP3 或 PCM WAV。"),
    AUDIO_DECODE:t("Could not decode consistent audio timing. Try exporting again.","声音解码或时间检查失败，请尝试重新导出素材。"),
    AUDIO_PLAY:t("Preview unavailable. Check media support in Chrome or Edge.","无法试听，请检查 Chrome 或 Edge 是否能播放文件。"),
    AUDIO_NAME:t("Use simple, different filenames without path separators.","请使用两个不同的文件名，不要含路径分隔符。"),
  };
  show("alert",Boolean(lastProblem));
  write("alert",lastProblem ? errors[lastProblem] || explain(lastProblem) : "");
}
function problem(code:string) { lastProblem=code; labelProblem(); }
function file(e:{name:string;data:string}) {
  const bytes=Uint8Array.from(atob(e.data),c=>c.charCodeAt(0));
  return new File([bytes],e.name,{type:e.name.endsWith(".mp3")?"audio/mpeg":"video/mp4"});
}
function phase(stage:string) {
  write("phase",stage==="camera" ? t("Reading the camera track…","读取录像原声…") :
    stage==="mix" ? t("Reading the edited sound…","读取成品音频…") :
    t("Finding shared sounds…","定位共同声音…"));
}
function stopWorker() {
  worker?.terminate();
  worker=undefined;
  show("busy",false);
  show("result",Boolean(edit));
  button("open").disabled=button("demo").disabled=false;
  button("export").disabled=!edit;
}
function load(camera:File,mix:File,demo=false) {
  pause();
  if (camera.name.toLowerCase()===mix.name.toLowerCase() || /[\\/:\0]/.test(camera.name+mix.name)) {
    problem("AUDIO_NAME"); return;
  }
  if (edit && edit!==initial && !confirm(t(
    "Replace this edit? Changes will be lost here. Exported MLT files reopen in Shotcut only.",
    "替换当前剪辑会丢失手动修改。导出的 MLT 可以在 Shotcut 里继续编辑。确定替换吗？"))) return;
  stopWorker();
  problem("");
  const url=URL.createObjectURL(new Blob([AUDIO_WORKER],{type:"text/javascript"}));
  try { worker=new Worker(url); }
  catch {problem("BROWSER");return;}
  finally {URL.revokeObjectURL(url);}
  show("busy",true); show("result",false);
  button("open").disabled=button("export").disabled=button("demo").disabled=true;
  const meter=el<HTMLProgressElement>("progress");
  meter.value=0;
  phase("camera");
  worker.onerror=()=>{stopWorker();problem("AUDIO_DECODE");};
  worker.onmessage=({data})=>{
    if (data.stage) {
      phase(data.stage);
      meter.value=(data.stage==="camera"?0:data.stage==="mix"?1:2)/3+data.ratio/3;
      return;
    }
    if (data.error) {stopWorker();problem(data.error);return;}
    try {validateEdit(data.edit);}
    catch {stopWorker();problem("DATA");return;}
    edit=data.edit;
    initial=edit;
    peaks=data.peaks;
    isDemo=demo;
    history.length=0;
    for(const [player,media] of [[monitor,camera],[audio,mix]] as const) {
      if (player.src) URL.revokeObjectURL(player.src);
      player.src=URL.createObjectURL(media);
    }
    monitor.muted=true;
    stopWorker();
    frame=0;
    render();
  };
  worker.postMessage({camera,mix});
}
function example() {load(file(EXAMPLE[0]),file(EXAMPLE[1]),true);}
function rangeAt(segments:Segment[], f:number) {
  let lo=0,hi=segments.length-1;
  while(lo<hi) {
    const mid=(lo+hi)>>>1;
    if(segments[mid].end>f) hi=mid;
    else lo=mid+1;
  }
  return lo;
}
// A split inside a blank section creates two editable rows but only one
// interruption in the picture. Preserve the rows for manual assignments.
function gapsIn(segments:Segment[]) {
  const gaps:{start:number;end:number}[]=[];
  for (const s of segments) {
    if (s.match) continue;
    const last=gaps.at(-1);
    if (last && last.end===s.start) last.end=s.end;
    else gaps.push({start:s.start,end:s.end});
  }
  return gaps;
}
function render() {
  if (!edit) return;
  const {reference:ref,sources:[src],segments}=edit;
  const fps=ref.fps;
  const gaps=gapsIn(segments);
  const blank=gaps.reduce((n,g)=>n+g.end-g.start,0);
  const linked=segments.filter(s=>s.match).length;
  write("summary",t(linked+" linked",linked+" 段已关联"));
  el("status").classList.toggle("incomplete",!!blank);
  write("status",blank ? t(gaps.length+(gaps.length===1?" gap":" gaps")+" · "+seconds(blank/fps)+" blank",
    gaps.length+" 处空白 · 共 "+seconds(blank/fps)) :
    t("Picture throughout","全程有画面"));
  show("longest",!!blank);
  if (blank) {
    const longest=gaps.reduce((a,b)=>a.end-a.start>=b.end-b.start?a:b);
    const time=seconds((longest.end-longest.start)/fps);
    write("longest",gaps.length===1?t("Go to gap","定位空白"):t("Longest gap · ","最长空白 · ")+time);
    button("longest").onclick=()=>jump(longest.start);
  }
  write("info",isDemo ? t("Demo · Only the MP3 and the original video were used to find these cuts.",
    "示例 · 仅用剪好的 MP3 和原录像定位剪点。") : src.name+"  →  "+ref.name);
  el("info").title=src.name+" / "+ref.name;
  write("rate",fps.toFixed(2)+" fps");
  write("long",seconds(src.frameCount/fps));
  write("short",seconds(ref.frameCount/fps));
  show("gap",gaps.length>1);
  button("undo").disabled=!history.length;
  seek.max=String(ref.frameCount-1);
  seek.setAttribute("aria-label",t("Mix position","成品音频位置"));
  button("prev").title=t("Previous frame","上一帧");
  button("next").title=t("Next frame","下一帧");
  button("demo").textContent=t("Run example again","重新运行示例");
  rows.replaceChildren();
  const list=document.createDocumentFragment();
  for(const [i,s] of segments.entries()) {
    const b=document.createElement("button");
    b.className="row"+(s.match?"":" gap");
    b.dataset.index=String(i);
    for(const field of [String(i+1).padStart(2,"0"),seconds(s.start/fps),
      s.match?seconds(s.match.sourceStart/fps):s.alternatives.length?t("Review","复核"):t("Gap","空白"),
      ((s.end-s.start)/fps).toFixed(2)+"s"]) {
      const span=document.createElement("span");
      span.textContent=field;
      b.append(span);
    }
    list.append(b);
  }
  rows.append(list);
  active=-1;
  jump(frame);
}

function redraw() {
  if(edit && active>=0) drawMap(map,edit,peaks,active,frame);
}
function paint(f:number) {
  if(!edit) return;
  const {reference:ref,segments}=edit;
  frame=Math.max(0,Math.min(ref.frameCount-1,f));
  const index=rangeAt(segments,frame);
  const changed=active!==index;
  if(changed) {
    rows.children[active]?.removeAttribute("aria-current");
    active=index;
    const row=rows.children[active] as HTMLElement;
    row.setAttribute("aria-current","true");
    const area=rows.getBoundingClientRect(), box=row.getBoundingClientRect();
    if (box.bottom>area.bottom || box.top<area.top) rows.scrollTop+=box.top-area.top;
  }
  const shot=segments[active];
  button("split").disabled=frame===shot.start;
  button("prev").disabled=frame===0;
  button("next").disabled=frame===ref.frameCount-1;
  write("time",seconds(frame/ref.fps)+" / "+seconds(ref.frameCount/ref.fps));
  show("blank",!shot.match);
  seek.value=String(frame);
  if (shot.match) {
    const offset=(shot.match.sourceStart-shot.start)/ref.fps;
    // Decoder timestamps can round a frame boundary down by a microsecond.
    // Seek into the middle of that frame while paused, keeping mix time exact.
    const position=Math.max(0,offset+(audio.paused?(frame+.5)/ref.fps:audio.currentTime));
    if(changed || audio.paused || (!monitor.seeking && Math.abs(position-monitor.currentTime)>.09)) {
      monitor.currentTime=position;
    }
    if(!audio.paused && monitor.paused) void monitor.play().catch(()=>{});
  } else monitor.pause();
  redraw();
}
function pause() {
  cancelAnimationFrame(animation);
  audio.pause();
  monitor.pause();
  write("play",t("▶ Play","▶ 播放"));
}
function jump(f:number) {
  if (!edit) return;
  pause();
  const target=Math.max(0,Math.min(f,edit.reference.frameCount-1));
  audio.currentTime=target/edit.reference.fps;
  paint(target);
}
function tick() {
  if(!edit || audio.paused) return;
  const f=Math.floor(audio.currentTime*edit.reference.fps);
  if(f!==frame) paint(f);
  animation=requestAnimationFrame(tick);
}
async function toggle() {
  if (!edit) return;
  if (!audio.paused) {pause();paint(frame);return;}
  if (frame===edit.reference.frameCount-1) jump(0);
  try {await audio.play();}
  catch {if(!audio.paused || audio.error) problem("AUDIO_PLAY");return;}
  if(audio.paused) return;
  write("play",t("Ⅱ Pause","Ⅱ 暂停"));
  paint(frame);
  tick();
}
audio.onended=()=>{if(edit)jump(edit.reference.frameCount-1);};
audio.onpause=()=>{if (audio.paused) pause();};
monitor.onerror=()=>problem("AUDIO_PLAY");
new ResizeObserver(redraw).observe(map);
seek.oninput=()=>jump(Number(seek.value));
function scrub(event:PointerEvent) {
  if(!edit) return;
  const bounds=seek.getBoundingClientRect();
  jump(Math.floor((event.clientX-bounds.left)*edit.reference.frameCount/bounds.width));
}
seek.onpointerdown=event=>{
  if(!event.isPrimary || event.button!==0) return;
  event.preventDefault();
  seek.setPointerCapture(event.pointerId);
  seek.focus({preventScroll:true});
  scrub(event);
};
seek.onpointermove=event=>{if(seek.hasPointerCapture(event.pointerId)) scrub(event);};
rows.onclick=e=>{
  const row=(e.target as HTMLElement).closest<HTMLButtonElement>("button.row");
  if(edit && row) jump(edit.segments[Number(row.dataset.index)].start);
};
button("prev").onclick=()=>jump(frame-1);
button("next").onclick=()=>jump(frame+1);
button("play").onclick=toggle;
button("gap").onclick=()=>{
  if(!edit) return;
  const gaps=gapsIn(edit.segments);
  if(gaps.length) jump((gaps.find(s=>s.start>frame)??gaps[0]).start);
};
document.addEventListener("keydown",e=>{
  if(!edit || worker || document.querySelector("dialog[open]") || e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.key===" " && (!(e.target instanceof HTMLButtonElement) ||
      e.target.matches(".row, .step, #play"))) {
    e.preventDefault();
    if (!e.repeat) void toggle();
  }
  if(e.key==="ArrowLeft"||e.key==="ArrowRight") {
    e.preventDefault();
    jump(frame+(e.key==="ArrowLeft"?-1:1));
  }
});
function change(updated:Edit) {
  if(!edit) return;
  history.push(edit);
  if(history.length>50) history.shift();
  edit=updated;
  render();
}
button("undo").onclick=()=>{if(history.length){edit=history.pop();render();}};
button("split").onclick=()=>{if(edit)change(splitAt(edit,active,frame));};
button("adjust").onclick=()=>{
  if(!edit) return;
  pause();
  const shot=edit.segments[active];
  const max=edit.sources[0].frameCount-(shot.end-shot.start);
  const entry=input("sourceIn");
  entry.max=String(max);
  entry.value=String(shot.match?.sourceStart??shot.alternatives[0]?.sourceStart??0);
  entry.disabled=button("apply").disabled=max<0;
  button("clear").disabled=!shot.match;
  write("cutTitle",t("Picture cut ","画面片段 ")+(active+1));
  write("limits",max<0?t("Split this gap into shorter sections first.","请先将此空白切成较短的片段。"):
    t("Available range ","可用范围 ")+"0 – "+max+" · "+edit.sources[0].name);
  dialog("trim").showModal();
};
el("set").onsubmit=e=>{
  e.preventDefault();
  if(!edit) return;
  change(assign(edit,active,{sourceId:edit.sources[0].id,sourceStart:Number(input("sourceIn").value),score:1,manual:true}));
  dialog("trim").close();
};
button("clear").onclick=()=>{
  if(!edit) return;
  const s=edit.segments[active];
  change(replace(edit,active,{...s,status:"missing",match:null,alternatives:s.match?[s.match]:[]}));
  dialog("trim").close();
};
button("open").onclick=()=>{pause();dialog("files").showModal();};
el("pick").onsubmit=e=>{
  e.preventDefault();
  const camera=input("cameraFile").files?.[0], mix=input("mixFile").files?.[0];
  if(!camera||!mix) return;
  dialog("files").close();
  load(camera,mix);
};
button("stop").onclick=stopWorker;
button("demo").onclick=example;
button("export").onclick=()=>{
  if(!edit)return;
  pause();
  const gap=edit.segments.reduce((n,s)=>n+(s.match?0:s.end-s.start),0);
  write("exportText",isDemo?t("Unzip all three files together. Open short.mlt in Shotcut.",
    "把三个文件一起解压，使用 Shotcut 打开 short.mlt。"):
    t("Place short.mlt in the same folder as both original files. Keep the filenames unchanged.",
      "把 short.mlt 和导入的两个文件放在同一目录，保留原文件名。"));
  write("exportGaps",gap?t(gap+" frames have no assigned picture and will be blank.",
    gap+" 帧还没有指定画面，导出后会留空。"):"");
  write("save",isDemo?t("Download ZIP","下载 ZIP"):t("Save MLT","保存 MLT"));
  dialog("download").showModal();
};
button("save").onclick=()=>{
  if(!edit) return;
  const project=toAudioMlt(edit);
  if(isDemo) {
    const data:Record<string,Uint8Array>={"short.mlt":new TextEncoder().encode(project),
      "LICENSE.txt":new TextEncoder().encode(MEDIA_LICENSE)};
    for (const item of EXAMPLE) data[item.name]=Uint8Array.from(atob(item.data),c=>c.charCodeAt(0));
    save("SpliceBack-audio-example.zip",new Uint8Array(zipSync(data,{level:0,mtime:new Date(2026,0,1)})),"application/zip");
  } else save("short.mlt",project,"application/xml");
  dialog("download").close();
};
window.addEventListener("beforeunload",event=>{
  if(edit && edit!==initial) {
    event.preventDefault();
    event.returnValue=true;
  }
});
function translate(toggle=false) {
  translateLabels(toggle);
  document.title=t("SpliceBack · Audio to video","SpliceBack · 声音反剪");
  labelProblem();
  if(edit && !worker) render();
}
button("lang").onclick=()=>translate(true);
button("guide").onclick=()=>{pause();dialog("help").showModal();};
button("credits").onclick=()=>{pause();dialog("licenses").showModal();};
for(const close of document.querySelectorAll<HTMLButtonElement>(".close")) {
  close.onclick=()=>close.closest("dialog")?.close();
}
translate();
example();
