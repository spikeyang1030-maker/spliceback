import { strToU8, zipSync } from "fflate";
import { toCsv, toMlt, toOtio, toXmeml } from "./core/export.ts";
import type { Mix } from "./core/mix.ts";
import { openSceneProgress, saveSceneProgress } from "./core/scene-progress.ts";
import { shotOrder } from "./order.ts";
import { splitMovie } from "./core/scenes.ts";
import { clock } from "./core/timing.ts";
import type { Clip, Still } from "./core/types.ts";
import { button, dialog, el, explain, input, save, show, t, video, write } from "./view.ts";

declare const WORKER_SOURCE: string;
declare const MEDIA_LICENSE: string;

interface Scan { reference: Clip; cuts: number[]; suggestions: number[]; stills: Still[]; mix: Mix }

// A split-only timeline has one file, no match candidates and no extra footage.
// Keep its edit history separate from the two-monitor source matching workspace.
export function findCuts(file: File, sample = false) {
  const panel = dialog("scenes");
  if (panel.open) return;
  const before = video("sceneBefore"), after = video("sceneAfter");
  const progress = el<HTMLProgressElement>("sceneProgress");
  const scrub = input("sceneFrame"), list = el<HTMLSelectElement>("sceneList");
  const format = el<HTMLSelectElement>("sceneFormat");
  const canvas = el<HTMLCanvasElement>("sceneStrip");
  const events = new AbortController();
  const {signal} = events;
  const listen = (id: string, action: ()=>void)=>button(id).addEventListener("click",action,{signal});
  const history: {cuts:number[]; pos:number}[] = [];
  let initial: number[] = [], cuts = initial;
  let src = "", workerUrl = "", worker: Worker | undefined;
  function stop() {
    worker?.terminate();
    worker = undefined;
    if (workerUrl) URL.revokeObjectURL(workerUrl);
    workerUrl = "";
  }
  function close() {
    stop();
    events.abort();
    for (const v of [before,after]) {
      v.removeAttribute("src");
      v.load();
    }
    if (src) URL.revokeObjectURL(src);
    list.replaceChildren();
    canvas.getContext("2d")!.clearRect(0,0,canvas.width,canvas.height);
    write("sceneName","");
    panel.close();
  }
  let orderChanged=()=>false;
  function changed() { return orderChanged() || cuts.length!==initial.length || cuts.some((n,i)=>n!==initial[i]); }
  let openAnother=false;
  function requestClose() {
    if (!changed()) { leave(); return; }
    show("orderReset",false);
    show("sceneDiscard",true);
    button("sceneKeep").focus();
  }
  function leave() {
    close();
    if (openAnother) input("singleFile").click();
  }
  listen("sceneClose",()=>{ openAnother=false; requestClose(); });
  listen("sceneOwn",()=>{ openAnother=true; requestClose(); });
  listen("sceneKeep",()=>{show("sceneDiscard",false); button("sceneExport").focus();});
  listen("sceneLeave",leave);
  panel.addEventListener("cancel",e=>{ e.preventDefault(); openAnother=false; requestClose(); },{signal});
  window.addEventListener("beforeunload",e=>{
    if (changed()) { e.preventDefault(); e.returnValue=true; }
  },{signal});
  show("sceneWork",false);
  show("sceneFiles",false);
  show("sceneNotice",false);
  input("sceneInput").value="";
  button("sceneSave").disabled=button("sceneOpen").disabled=false;
  show("sceneBusy",true);
  show("sceneDiscard",false);
  show("sceneVideoError",false);
  show("sceneError",false);
  show("sceneKitNote",sample);
  write("sceneExport",sample?t("Download video + project ZIP","下载样片和工程 ZIP"):t("Download timeline","下载时间线"));
  show("sceneOwn",sample);
  show("sceneProgress",true);
  progress.value = 0;
  button("sceneExport").disabled=false;
  write("sceneName",file.name);
  write("sceneStage",t("Looking for hard cuts…","正在检测画面突变…"));
  panel.showModal();

  function fail(code:string) {
    stop();
    show("sceneProgress",false);
    write("sceneStage",explain(code));
  }
  function review(scan:Scan) {
    const {reference,stills,mix} = scan;
    const {frameCount:count,fps,width,height} = reference;
    cuts = initial = scan.cuts;
    let pos = cuts[0] ?? scan.suggestions[0] ?? 1;
    let pending:number[]=[];
    // Keep the cut being adjusted selected until the cursor reaches another.
    let anchor = cuts[0] ?? 0;
    write("sceneName",file.name+"  ·  "+width+" × "+height+"  ·  "+Number(fps.toFixed(3))+" fps");
    list.setAttribute("aria-label",t("Jump to cut","选择剪点"));
    format.setAttribute("aria-label",t("Timeline format","时间线格式"));
    format.value="mlt";
    scrub.max=String(count-1);
    scrub.setAttribute("aria-label",t("First frame after the cut","剪点后第一帧"));
    for (const [id,en,zh] of [["sceneBack","Previous frame","上一帧"],["sceneForward","Next frame","下一帧"]]) {
      button(id).setAttribute("aria-label",t(en,zh));
    }
    src = URL.createObjectURL(file);
    for (const v of [before,after]) {
      v.addEventListener("error",()=>show("sceneVideoError",true),{signal});
      v.addEventListener("loadedmetadata",()=>seek(v),{signal});
      v.src=src;
    }
    function seek(v: HTMLVideoElement) {
      if (v.readyState && !v.error) v.currentTime=(pos-(v===before?1:0)+.35)/fps;
    }

    // Draw a bounded strip. Its ticks are exact even when the thumbnail
    // nearest a position is several seconds away in a long movie.
    function strip() {
      const g=canvas.getContext("2d")!;
      const tile=document.createElement("canvas");
      tile.width=192; tile.height=108;
      const tx=tile.getContext("2d")!;
      g.fillStyle="#101215";
      g.fillRect(0,0,canvas.width,canvas.height);
      let j=0;
      for(let i=0;i<9 && stills.length;i++) {
        const n=(i+.5)*count/9;
        while(j+1<stills.length && stills[j+1].frame<=n) j++;
        tx.putImageData(stills[j].image,0,0);
        g.drawImage(tile,i*160,0,160,90);
      }
      g.fillStyle="#0a101455";
      g.fillRect(0,0,1440,90);
      g.fillStyle="#ffb681";
      for(const n of pending) g.fillRect(Math.round((n-1)/(count-2)*1439)-3,0,6,90);
      for(const n of cuts) {
        const x=Math.round((n-1)/(count-2)*1439);
        g.fillStyle="#0a1713"; g.fillRect(x-4,0,8,90);
        g.fillStyle="#beef89"; g.fillRect(x-2,0,4,90);
        g.fillRect(x-7,0,14,10);
      }
    }
    const order=shotOrder(file,reference,stills,signal,()=>cuts,()=>pos,note);
    let initialOrder:number[]|undefined;
    orderChanged=()=>{
      const current=order.current();
      if (!initialOrder) return order.changed();
      return initialOrder.some((id,i)=>id!==(current?.[i] ?? i));
    };
    function display() {
      order.availability();
      write("sceneCount",t(cuts.length+" cuts · "+(cuts.length+1)+" shots",
        cuts.length+" 个剪点 · "+(cuts.length+1)+" 个镜头"));
      const accepted=new Set(cuts);
      pending=scan.suggestions.filter(n=>!accepted.has(n));
      show("sceneSuggest",pending.length>0);
      write("sceneSuggest",t("Check possible cuts ("+pending.length+") →","查看可能的剪点（"+pending.length+"）→"));
      list.replaceChildren(new Option(t("Between cuts","非剪点"),""));
      list.options[0].disabled=true;
      const items=document.createDocumentFragment();
      cuts.forEach((n,i)=>items.append(new Option("#"+(i+1)+"  ·  "+clock(n,fps),String(n))));
      list.append(items);
      list.disabled=!cuts.length;
      strip();
      update();
    }
    function update() {
      const fixed=cuts.includes(pos);
      if (fixed) anchor=pos;
      if (pending.includes(pos)) anchor=0;
      list.value=fixed?String(pos):"";
      scrub.value=String(pos);
      write("sceneA","#"+(pos-1));
      write("sceneB","#"+pos);
      write("sceneTime",clock(pos,fps));
      seek(before); seek(after);
      button("sceneBack").disabled=pos<=1;
      button("sceneForward").disabled=pos>=count-1;
      button("scenePrev").disabled=!cuts.length || pos<=cuts[0];
      button("sceneNext").disabled=!cuts.length || pos>=cuts[cuts.length-1];
      write("sceneToggle",fixed?t("Remove cut","移除剪点"):t("Add cut","添加剪点"));
      const canMove=!fixed && !!anchor && !cuts.some(n=>n>Math.min(pos,anchor) && n<Math.max(pos,anchor));
      show("sceneMove",canMove);
      if (canMove) write("sceneMove",t("Move #"+anchor+" here","把第 "+anchor+" 帧的剪点移到这里"));
      button("sceneUndo").disabled=!history.length;
      write("sceneHint",pending.includes(pos) ?
        t("Possible cut. It will not be exported unless you choose Add cut.","这里可能有剪点。确认后点「添加剪点」，否则导出时会保留连续画面。") : !cuts.length ? t("No cuts marked. Scrub to the first frame of a new shot and add a cut.",
        "还没有剪点。拖到新镜头的第一帧，点「添加剪点」。") :
        t("Check both sides of each cut. Use ← → to step, then move, add or remove a cut.",
          "比较剪点两侧的画面。用 ← → 逐帧查看，可移动、添加或移除剪点。"));
      show("sceneDiscard",false);
      show("sceneError",false);
    }
    function move(n:number) { pos=Math.min(count-1,Math.max(1,n)); update(); }
    function adjacent(direction:number) {
      const n=direction>0 ? cuts.find(n=>n>pos) : cuts.slice().reverse().find(n=>n<pos);
      if (n!==undefined) move(n);
    }
    function revise(remove:number, add:number) {
      history.push({cuts,pos});
      if (history.length>50) history.shift();
      cuts=cuts.filter(n=>n!==remove);
      if (add) { cuts.push(add); cuts.sort((a,b)=>a-b); }
      anchor=add;
      display();
    }
    listen("sceneSuggest",()=>{ if (pending.length) move(pending.find(n=>n>pos) ?? pending[0]); });
    listen("scenePrev",()=>adjacent(-1));
    listen("sceneNext",()=>adjacent(1));
    listen("sceneBack",()=>move(pos-1));
    listen("sceneForward",()=>move(pos+1));
    listen("sceneToggle",()=>cuts.includes(pos)?revise(pos,0):revise(0,pos));
    listen("sceneMove",()=>{if (!button("sceneMove").hidden) revise(anchor,pos);});
    listen("sceneUndo",()=>{
      const prior=history.pop();
      if (!prior) return;
      ({cuts,pos}=prior);
      anchor=0;
      display();
    });
    scrub.addEventListener("input",()=>move(scrub.valueAsNumber),{signal});
    list.addEventListener("change",()=>move(Number(list.value)),{signal});
    panel.addEventListener("keydown",e=>{
      if (order.current() || e.target instanceof HTMLSelectElement || e.altKey || e.ctrlKey || e.metaKey) return;
      const d=e.key==="ArrowRight"?1:e.key==="ArrowLeft"?-1:0;
      if (!d) return;
      e.preventDefault();
      if (e.shiftKey) adjacent(d);
      else move(pos+d);
    },{signal});

    function note() {
      write("sceneExport",sample ? order.changed() ?
        t("Original + reordered project ZIP","下载原片和重排工程 ZIP") :
        t("Download video + project ZIP","下载样片和工程 ZIP") :
        t("Download timeline","下载时间线"));
      const audio = format.value==="mlt" || format.value==="otio";
      const mixNote = !audio ? t("Picture timing only.","仅含画面时间信息。") :
        mix.status==="ready" ? order.current() ?
        t("A1 stays in the original order. Only the picture moves.","A1 声音保持原顺序，只有画面改变位置。") :
        t("One continuous audio track on A1.","声音完整保留在 A1 轨道。") :
        mix.status==="silent" ? t("Silent video.","静音视频。") :
        t("Audio timing or format unsupported. Picture only.","声音格式或时间不兼容，仅导出画面。");
      write("sceneAudio",mixNote+" "+t("Keep the project beside this video. Only footage in this file is available.",
        "工程和视频放在同一文件夹。只能使用成片里已有的画面。"));
    }
    format.addEventListener("change",note,{signal});
    listen("sceneExport",async()=>{
      const download=button("sceneExport");
      download.disabled=true;
      try {
        const edit=splitMovie(reference,cuts,order.current());
        const mixOk=mix.status==="ready";
        const ext=format.value;
        const text=ext==="mlt"?toMlt(edit,"",mixOk):ext==="otio"?toOtio(edit,"",mixOk):
          ext==="xml"?toXmeml(edit):toCsv(edit);
        if (sample) {
          // Sample users need the movie referenced by their new timeline.
          // Private input never enters an archive or a sample download.
          const data=new Uint8Array(await file.arrayBuffer());
          if (signal.aborted) return;
          const zip=zipSync({[file.name]:data,["shots."+ext]:strToU8(text),
            "shots.csv":strToU8(toCsv(edit)), "LICENSE.txt":strToU8(MEDIA_LICENSE)},
            {level:0,mtime:new Date(2026,0,1)});
          save("SpliceBack-shots.zip",new Uint8Array(zip),"application/zip");
        } else {
          save("SpliceBack-shots."+ext,text,ext==="csv"?"text/csv":"application/octet-stream");
        }
        // A download event cannot tell us whether the file was saved.
        // Keep the warning for cuts changed since the scan.
        show("sceneDiscard",false);
        show("sceneError",false);
      } catch {
        if (!signal.aborted) { show("sceneError",true); write("sceneError",explain("DATA")); }
      } finally { if (!signal.aborted) download.disabled=false; }
    });
    function notice(message:string,error=false) {
      el("sceneNotice").classList.toggle("error",error);
      write("sceneNotice",message);
      show("sceneNotice",true);
    }
    async function transfer(action:()=>Promise<void>) {
      if (button("sceneSave").disabled) return;
      button("sceneSave").disabled=button("sceneOpen").disabled=true;
      notice(t("Checking the video…","正在核对视频…"));
      try { await action(); }
      catch (error) {
        if (signal.aborted) return;
        const code=error instanceof Error ? error.message : "";
        notice(code==="CUT_VIDEO" ? t("This progress belongs to another video. Open the original video first.",
          "进度与当前视频不符。请先打开保存时使用的原视频。") :
          code==="SESSION_CRYPTO" || code==="SESSION_FILES" ? explain(code) :
          t("Use the cuts.json progress file saved from this view (up to 1 MiB).",
            "请选择在此窗口保存的 cuts.json 进度文件，最大 1 MiB。"),true);
      } finally {
        if (!signal.aborted) button("sceneSave").disabled=button("sceneOpen").disabled=false;
      }
    }
    listen("sceneSave",()=>void transfer(async()=>{
      const text=await saveSceneProgress(file,reference,{cuts,frame:pos,layout:order.layout()});
      if (signal.aborted) return;
      save("SpliceBack.cuts.json",text,"application/json");
      notice(t("Keep the JSON and video together. To resume, detect cuts on the same video and choose Load progress.",
        "请保留 JSON 和原视频。下次先对同一视频检测剪点，再点「载入进度」。"));
    }));
    const picker=input("sceneInput");
    listen("sceneOpen",()=>picker.click());
    picker.addEventListener("change",()=>{
      const saved=picker.files?.[0];
      picker.value="";
      if (!saved) return;
      void transfer(async()=>{
        const restored=await openSceneProgress(saved,file,reference);
        if (signal.aborted) return;
        // Ask only after validating the file. A failed or cancelled import
        // must preserve even a running preview and both undo stacks.
        if ((changed() || history.length || order.hasPreviewOrUndo()) && !confirm(t(
          "Replace the current cuts and order? This clears undo history and any MP4 preview.",
          "用保存的剪点和顺序替换当前内容？撤销记录和 MP4 预览将清空。"))) {
          show("sceneNotice",false);
          return;
        }
        order.clear();
        history.length=0;
        initial=cuts=restored.cuts;
        initialOrder=restored.layout?.order;
        pos=restored.frame;
        anchor=0;
        display();
        if (restored.layout) order.start(restored.layout);
        else { note(); scrub.focus({preventScroll:true}); }
        notice(t("Loaded the saved cuts and shot order.","已载入保存的剪点和镜头顺序。"));
      });
    },{signal});
    show("sceneFiles",true);
    show("sceneBusy",false);
    show("sceneWork",true);
    note();
    display();
    if (sample && new URLSearchParams(location.search).get("order")==="1") button("sceneReorder").click();
  }
  try {
    workerUrl=URL.createObjectURL(new Blob([WORKER_SOURCE],{type:"text/javascript"}));
    worker=new Worker(workerUrl);
    worker.onerror=()=>fail("BROWSER");
    worker.onmessage=({data})=>{
      if (!worker) return;
      if (data.type==="decode") progress.value=data.p;
      if (data.type==="error") fail(data.message);
      if (data.type==="split") { stop(); review(data); }
    };
    worker.postMessage({split:file});
  } catch { fail("BROWSER"); }
}
