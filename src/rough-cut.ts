import { strToU8, zipSync } from "fflate";
import { toCsv, toRoughMlt } from "./core/export.ts";
import { roughCutPlan } from "./core/rough-cut.ts";
import { clock } from "./core/timing.ts";
import type { Edit } from "./core/types.ts";
import { button, dialog, el, save, show, t, video, write } from "./view.ts";

declare const RENDER: string;
declare const MEDIA_LICENSE: string;

/** A temporary preview. Keep the timeline and all review choices untouched. */
export function showRoughCut(edit: Edit, files: File[], sample: boolean, review: (frame: number) => void) {
  const plan = roughCutPlan(edit);
  if (!plan) return;
  const {width, height, wideFrames, portraitFrames, limit} = plan;
  const {fps, frameCount} = edit.reference;
  const panel = dialog("roughCut"), player = video("roughPlayer");
  const meter = el<HTMLProgressElement>("roughProgress");
  let worker: Worker | undefined, movie: Blob | undefined;

  const duration = (frames: number) => (frames/fps).toFixed(2) + t(" s", " 秒");
  const label = (n: number) => n + t(" frames", " 帧");
  write("roughSpecs", width+" × "+height+" · "+Number(fps.toFixed(3))+" fps · "+duration(frameCount));
  write("wideTotal", t("Wide ", "横屏 ")+label(wideFrames));
  write("verticalTotal", t("Portrait ", "竖屏 ")+label(portraitFrames));
  write("roughGuide", sample ?
    t("The ZIP includes the demo videos, rough.mlt and cuts.csv. Unzip together and open rough.mlt in Shotcut.",
      "ZIP 含示例视频、rough.mlt 和 cuts.csv。一起解压，用 Shotcut 打开 rough.mlt。") :
    t("Extract rough.mlt and cuts.csv beside the original takes and the portrait export. Your media stays out of the ZIP.",
      "将 rough.mlt 和 cuts.csv 与原片、竖屏成片放在同一目录。ZIP 不含你的视频。"));

  const rail = el("roughBar"), list = el("roughShots");
  let open=true;
  rail.replaceChildren();
  list.replaceChildren();
  list.classList.remove("hasMovie");
  for (const [i,shot] of edit.segments.entries()) {
    const stripe = document.createElement("span");
    stripe.style.flexGrow = String(shot.end-shot.start);
    rail.append(stripe);
    if (shot.match) continue;
    stripe.className = "portrait";
    const row = document.createElement("button");
    const index = document.createElement("b"), range = document.createElement("span"), reason = document.createElement("span");
    index.textContent = "#"+String(i+1).padStart(2,"0");
    range.textContent = clock(shot.start,fps)+" – "+clock(shot.end,fps);
    reason.textContent = shot.status==="kept" ? t("Kept", "已沿用") :
      shot.status==="missing" ? t("Missing", "未找到") : t("Unconfirmed", "待确认");
    const action = document.createElement("strong");
    action.textContent = t("Review →", "复核 →");
    row.append(index,range,reason,action);
    row.onclick = () => { panel.close(); review(shot.start); };
    const inspect = document.createElement("button");
    inspect.className = "roughLocate";
    inspect.textContent = t("View frame","看片段首帧");
    inspect.setAttribute("aria-label", t("View first frame of shot ", "查看镜头首帧 ")+index.textContent);
    inspect.onclick = () => {
      player.pause();
      // Seek inside the frame to allow for rounding in the movie timebase.
      player.currentTime = (shot.start+.25)/fps;
      player.scrollIntoView({block:"nearest"});
    };
    const group = document.createElement("div");
    group.append(row,inspect);
    list.append(group);
  }
  const unavailable = limit==="RENDER_LIMIT" ?
    t("Over the MP4 limit of 120 seconds, 7,200 frames or 60 fps. Use the Shotcut project.",
      "超过 MP4 的 120 秒、7200 帧或 60 fps 限制，请使用 Shotcut 工程。") :
    limit ? t("A rough MP4 needs even dimensions and at most 1920 × 1080 pixels in area. Use the Shotcut project.",
      "粗剪 MP4 宽高须为偶数，像素总数不超过 1920 × 1080。请下载 Shotcut 工程。") : "";
  button("roughStart").disabled = !!limit;
  write("roughStatus", unavailable);
  show("roughPlayer", false);
  show("roughSave", false);
  show("roughStart", true);
  show("roughWorking", false);
  button("roughProject").disabled = false;
  meter.setAttribute("aria-label",t("Rendering","正在生成"));

  function stop() {
    if (worker) {
      const task=worker;
      worker=undefined;
      task.onmessage=task.onerror=null;
      task.postMessage(null);
      setTimeout(()=>task.terminate(),500);
    }
    show("roughWorking",false);
    show("roughStart",!movie);
    button("roughProject").disabled=false;
    list.inert=false;
  }
  panel.onclose=()=>{
    open=false;
    stop();
    player.onloadedmetadata=null;
    player.pause();
    if (player.src) {
      URL.revokeObjectURL(player.src);
      player.removeAttribute("src");
      player.load();
    }
    movie=undefined;
    button("roughProject").onclick=button("roughStart").onclick=button("roughSave").onclick=button("roughStop").onclick=null;
    list.replaceChildren();
    panel.onclose=null;
  };
  button("roughStop").onclick=()=>{
    stop();
    write("roughStatus",t("Render canceled.","已取消生成。"));
  };
  button("roughSave").onclick=()=>{
    if (movie) save("SpliceBack-rough.mp4",movie,"video/mp4");
  };
  button("roughStart").onclick=()=>{
    if (movie || worker || limit) return;
    function fail() {
      stop();
      write("roughStatus",t("Could not make the MP4. Try desktop Chrome or Edge, or use the Shotcut ZIP.",
        "未能生成 MP4。请用桌面版 Chrome 或 Edge 再试，也可下载 Shotcut 工程。"));
    }
    meter.value=0;
    show("roughStart",false);
    show("roughWorking",true);
    list.inert=true;
    button("roughProject").disabled=true;
    write("roughStatus", t("Rendering locally…","正在本机生成…"));
    try {
      const url=URL.createObjectURL(new Blob([RENDER],{type:"text/javascript"}));
      try {worker=new Worker(url);} finally {URL.revokeObjectURL(url);}
      const task=worker;
      task.onmessage=({data})=>{
        if (task!==worker) return;
        if (data.error) return fail();
        if (data.movie instanceof Blob) {
          movie=data.movie;
          task.terminate();
          worker=undefined;
          stop();
          player.onloadedmetadata=()=>list.classList.add("hasMovie");
          player.src=URL.createObjectURL(data.movie);
          show("roughPlayer",true);
          show("roughSave",true);
          write("roughStatus",(data.movie.size/1048576).toFixed(2)+t(" MiB · No audio", " MiB · 无声"));
          panel.scrollTop=0;
        } else meter.value=data.ratio;
      };
      task.onerror=()=>{if (task===worker) fail();};
      task.postMessage({rough:true,edit,files});
    } catch { fail(); }
  };
  button("roughProject").onclick=async()=>{
    button("roughProject").disabled=true;
    try {
      const items: Record<string,Uint8Array> = {
        "rough.mlt":strToU8(toRoughMlt(edit)),
        "cuts.csv":strToU8(toCsv(edit)),
      };
      if (sample) {
        items["LICENSE.txt"]=strToU8(MEDIA_LICENSE);
        for (const f of files) items[f.name]=new Uint8Array(await f.arrayBuffer());
      }
      if (open && panel.open) save("SpliceBack-rough.zip",new Uint8Array(zipSync(items,{level:0})),"application/zip");
    } catch {
      if (open) write("roughStatus",t("Could not package the project. Check media filenames.","工程打包失败，请检查媒体文件名。"));
    } finally {if (open && !worker) button("roughProject").disabled=false;}
  };
  panel.showModal();
  panel.scrollTop=0;
}
