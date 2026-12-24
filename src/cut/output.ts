import { mp4Limit } from "../core/recut.ts";
import { strToU8, zipSync } from "fflate";
import { originalSizePlan, toCsv, toMlt, toSourceMlt } from "../core/export.ts";
import type { Edit } from "../core/types.ts";
import { button,dialog,el,input,save,show,t,video,write } from "./view.ts";
import { updateSoundExport, useSourceSound } from "./source-sound.ts";
import { pause } from "./preview.ts";

declare const RENDER:string;
declare const MEDIA_LICENSE:string;

export function localWorker(code:string) {
  const url=URL.createObjectURL(new Blob([code],{type:"text/javascript"}));
  try {return new Worker(url);} finally {URL.revokeObjectURL(url);}
}

const player=video("result");
let movie: {blob:Blob; sourceSound:boolean}|undefined;
let renderer: Worker|undefined;
let failure="";

export function invalidate() {
  if(renderer) stop();
  if(movie) {
    player.pause();
    player.muted=true;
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
  if(code==="RENDER_AUDIO_CODEC" || code==="RENDER_AUDIO") {
    const reason=code==="RENDER_AUDIO_CODEC" ?
      t("This browser couldn’t encode AAC audio.","当前浏览器无法编码 AAC 音频。") :
      t("Couldn’t render audio from the takes.","无法生成原片同期声。");
    return reason+t(" Choose Get project → Use audio from the takes to continue in Shotcut, or make a silent MP4.",
      "点「导出剪辑工程」并勾选「使用原片同期声」，在 Shotcut 中继续。也可生成静音 MP4。");
  }
  const phrases:Record<string,string>={
    RENDER_SIZE:t("Use even, equal take sizes up to 1920×1080 pixels in area, or all 3840×2160.",
      "请统一使用 3840×2160 原片，或统一为宽高均为偶数、像素总数不超过 1920×1080 的尺寸。"),
    RENDER_UHD_LIMIT:t("For 3840×2160 MP4, trim to 30 seconds or less and use up to 30 fps.",
      "生成 3840×2160 MP4 时，时长请控制在 30 秒内，帧率不超过 30。"),
    RENDER_COLOR:t("Use SDR footage with supported colour tags.","请用带有支持的色彩标记的 SDR 素材。"),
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
  const blocked=mp4Limit(edit);
  button("render").disabled=!!blocked;
  updateSoundExport();
  show("limit",!!(blocked||failure));
  if(blocked||failure) write("limit",message(blocked||failure)+
    (edit.portrait && !originalSizePlan(edit,"mlt")?.available ? " "+portraitWarning() : ""));
  if(movie) {
    const {width,height}=edit.sources.find(s=>s.id===edit.segments[0].match!.sourceId)!;
    write("ready",movie.sourceSound?t("Press play to hear your cut","播放改剪版，听听原声"):t("Your new cut","你的改剪版"));
    write("movie",width+" × "+height+" · "+(frameCount/fps).toFixed(2)+" s · "+
       (movie.blob.size/1048576).toFixed(2)+" MiB · "+
       (movie.sourceSound?t("Take audio · AAC","原片同期声 · AAC"):t("No audio","无声")));
  }
}

dialog("packing").oncancel=e=>{e.preventDefault();stop();};
button("stop").onclick=stop;
player.onplay=pause;
button("download").onclick=()=>{
  if(movie) save(movie.sourceSound?"SpliceBack-recut-sound.mp4":"SpliceBack-recut.mp4",movie.blob,"video/mp4");
};

export function render(edit:Edit,sources:File[],sourceSound=false) {
  if(renderer || button(sourceSound?"renderSound":"render").disabled) return;
  pause();
  player.pause();
  if(movie?.sourceSound===sourceSound){el("delivery").scrollIntoView({block:"nearest"});return;}
  invalidate();
  const meter=el<HTMLProgressElement>("meter");
  meter.value=0;
  write("work",sourceSound?t("Rendering with take audio…","正在本机生成原声 MP4…"):t("Rendering on this device…","正在本机渲染…"));
  dialog("packing").showModal();
  function fail(code:string) {
    stop();
    failure=code;
    outputInfo(edit);
    el("limit").scrollIntoView({block:"nearest"});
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
        movie={blob:data.movie,sourceSound};
        player.muted=!sourceSound;
        player.src=URL.createObjectURL(data.movie);
        show("delivery",true);
        outputInfo(edit);
        el("delivery").scrollIntoView({block:"nearest"});
        if(!sourceSound) void player.play().catch(()=>{});
      } else meter.value=data.ratio;
    };
    task.postMessage({edit,files:sources,sourceSound});
  } catch {fail("RENDER_CODEC");}
}

export function portraitWarning() {
  return t("The takes have different sizes. The Shotcut project will stay in 9:16.",
    "所用原片尺寸不同，Shotcut 工程将保持 9:16 竖屏。");
}

export function project(edit:Edit,sources:File[],demo:boolean) {
  pause();
  player.pause();
  input("takeSound").checked=false;
  const full=originalSizePlan(edit,"mlt")?.available===true;
  write("packageNote",demo?t("Unzip the project together with the included videos. Open recut.mlt in Shotcut. The CSV lists the new cut points.",
    "把工程和附带的原片一起解压。用 Shotcut 打开 recut.mlt，CSV 记录了新剪点。"):
    t("Unzip recut.mlt and the CSV beside the original takes. Keep the filenames. Your videos are not included.",
    "将 recut.mlt 和 CSV 解压到原片所在目录。请保留原文件名，ZIP 不含你的素材。"));
  if (edit.portrait) el("packageNote").prepend(full ?
    t("16:9 landscape project. ","16:9 横屏工程。") : portraitWarning()+" ");
  button("save").onclick=async()=>{
    const submit=button("save");
    submit.disabled=true;
    try {
      // Never attach the old mix to a timeline with moved cuts.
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
