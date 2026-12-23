import { strToU8, zipSync } from "fflate";
import { originalSizePlan, toCsv, toMlt, toSourceMlt } from "../core/export.ts";
import type { Edit } from "../core/types.ts";
import { button,dialog,el,input,save,show,t,video,write } from "./view.ts";
import { useSourceSound } from "./source-sound.ts";
import { pause } from "./preview.ts";

declare const RENDER:string;
declare const MEDIA_LICENSE:string;

export function localWorker(code:string) {
  const url=URL.createObjectURL(new Blob([code],{type:"text/javascript"}));
  try {return new Worker(url);} finally {URL.revokeObjectURL(url);}
}

const player=video("result");
let movie: Blob|undefined;
let renderer: Worker|undefined;
let failure="";

export function invalidate() {
  if(movie) {
    player.pause();
    URL.revokeObjectURL(player.src);
    player.removeAttribute("src");
    player.load();
    movie=undefined;
  }
  failure="";
  show("delivery",false);
  show("limit",false);
}

function message(code:string) {
  const phrases:Record<string,string>={
    RENDER_SIZE:t("For MP4 use takes of the same size, with even dimensions up to 1920×1080 pixels in area.",
      "生成 MP4 需要所用原片尺寸一致、宽高为偶数，像素总数不超过 1920×1080。"),
    RENDER_LIMIT:t("For MP4 stay within 120 seconds, 7,200 frames and 60 fps.",
      "生成 MP4 时请控制在 120 秒、7200 帧和每秒 60 帧以内。"),
    RENDER_SOURCE:t("Could not read all required frames. Check the source files.",
      "部分原片帧读取失败，请检查素材。"),
    PROJECT:t("Could not package this edit.","此工程打包失败。"),
  };
  return (phrases[code]??t("H.264 encoding failed here. Try desktop Chrome or Edge.",
    "浏览器未能完成 H.264 编码，请尝试桌面版 Chrome 或 Edge。"))+
    (code==="PROJECT"?"":t(" You can still get the Shotcut project.","仍可下载 Shotcut 工程。"));
}

function stop() {
  if(renderer) {
    const task=renderer;
    renderer=undefined;
    task.onmessage=task.onerror=null;
    task.postMessage(null);
    setTimeout(()=>task.terminate(),500);
  }
  dialog("packing").close();
}

export function outputInfo(edit:Edit) {
  const {fps,frameCount}=edit.reference;
  const sources=new Map(edit.sources.map(s=>[s.id,s]));
  const used=edit.segments.map(s=>sources.get(s.match!.sourceId)!);
  const {width,height}=used[0];
  const blocked=frameCount>7200 || frameCount>120*fps || fps>60 ? "RENDER_LIMIT" :
    width%2 || height%2 || width*height>1920*1080 || used.some(s=>s.width!==width||s.height!==height) ? "RENDER_SIZE" : "";
  button("render").disabled=!!blocked;
  show("limit",!!(blocked||failure));
  if(blocked||failure) write("limit",message(blocked||failure));
  if(movie) {
    write("ready",t("Your new cut","你的改剪版"));
    write("movie",width+" × "+height+" · "+(frameCount/fps).toFixed(2)+" s · "+
       (movie.size/1048576).toFixed(2)+" MiB · "+t("No audio","无声"));
  }
}

dialog("packing").oncancel=e=>{e.preventDefault();stop();};
button("stop").onclick=stop;
player.onplay=pause;
button("download").onclick=()=>{if(movie) save("SpliceBack-recut.mp4",movie,"video/mp4");};

export function render(edit:Edit,sources:File[]) {
  pause();
  player.pause();
  if(movie){el("delivery").scrollIntoView({block:"nearest"});return;}
  const meter=el<HTMLProgressElement>("meter");
  meter.value=0;
  write("work",t("Rendering on this device…","正在本机渲染…"));
  dialog("packing").showModal();
  function fail(code:string) {
    stop();
    failure=code;
    outputInfo(edit);
  }
  try {
    const task=renderer=localWorker(RENDER);
    task.onerror=()=>{if(task===renderer) fail("RENDER_CODEC");};
    task.onmessage=({data})=>{
      if(task!==renderer) return;
      if(data.error) {fail(data.error);return;}
      if(data.movie instanceof Blob) {
        task.terminate();
        renderer=undefined;
        dialog("packing").close();
        failure="";
        movie=data.movie;
        player.src=URL.createObjectURL(data.movie);
        show("delivery",true);
        outputInfo(edit);
        el("delivery").scrollIntoView({block:"nearest"});
        void player.play().catch(()=>{});
      } else meter.value=data.ratio;
    };
    task.postMessage({edit,files:sources});
  } catch {fail("RENDER_CODEC");}
}

export function project(edit:Edit,sources:File[],demo:boolean) {
  pause();
  player.pause();
  input("takeSound").checked=false;
  write("packageNote",demo?t("Unzip the project together with the three original videos. Open recut.mlt in Shotcut. The CSV lists the new cut points.",
    "把工程和三份原片一起解压。用 Shotcut 打开 recut.mlt，CSV 记录了新剪点。"):
    t("Unzip recut.mlt and the CSV beside the original takes. Keep the filenames. Your videos are not included.",
    "将 recut.mlt 和 CSV 解压到原片所在目录。请保留原文件名，ZIP 不含你的素材。"));
  button("save").onclick=async()=>{
    const submit=button("save");
    submit.disabled=true;
    try {
      // Never attach the old mix to a timeline with moved cuts.
      const full=originalSizePlan(edit,"mlt")?.available===true;
      const files:Record<string,Uint8Array>={
        "recut.mlt":strToU8(useSourceSound()?toSourceMlt(edit,full):toMlt(edit,"",false,full)),
        "recut.csv":strToU8(toCsv(edit)),
      };
      if(demo) {
        files["LICENSE.txt"]=strToU8(MEDIA_LICENSE);
        for (const file of sources) files[file.name]=new Uint8Array(await file.arrayBuffer());
      }
      save("SpliceBack-recut.zip",new Uint8Array(zipSync(files,{level:0,mtime:new Date(2026,0,1)})),"application/zip");
    } catch {
      failure="PROJECT";
      outputInfo(edit);
    } finally {
      submit.disabled=false;
      dialog("package").close();
    }
  };
  dialog("package").showModal();
}
