import { whenPresented } from "./presented.ts";
import { comparisonPlan } from "./core/comparison.ts";
import { toPortraitMlt } from "./core/export.ts";
import { cropWidth } from "./core/portrait-geometry.ts";
import { panPath, reframe } from "./core/reframe.ts";
import type { Edit } from "./core/types.ts";
import { button, dialog, el, input, range, save, show, t, video, write } from "./view.ts";

declare const RENDER: string;

/** A separate export session. Only the new MP4 or Shotcut project gets the
 * revised framing. Never overwrite the review or the measured crop. */
export function showReframe(edit: Edit, files: File[], frame: number,
                            pack?: (draft:Edit)=>Promise<void>) {
  const panel = dialog("reframe");
  let index = edit.segments.findIndex(s=>s.start<=frame && frame<s.end);
  const {width,height,fps} = edit.reference;
  const available = width%2===0 && height%2===0 && !!comparisonPlan(edit,index);
  show("panBody",available);
  show("panUnavailable",!available);
  panel.showModal();
  if (!available) return;

  const complete = !!comparisonPlan(edit,null);
  const changes = new Map<number,Map<number,number>>();
  const fields = el<HTMLFieldSetElement>("panFields");
  const pick = el<HTMLSelectElement>("panShot");
  const wide = el<HTMLCanvasElement>("panWide"), tall = el<HTMLCanvasElement>("panTall");
  const left = wide.getContext("2d")!, right = tall.getContext("2d")!;
  const movie = video("panMovie"), meter = el<HTMLProgressElement>("panMeter");
  const x = input("panX");
  const controller = new AbortController();
  const {signal} = controller;
  const click = (id:string,fn:()=>void) => button(id).addEventListener("click",fn,{signal});
  let source: HTMLVideoElement | undefined, rendered: Blob | undefined, worker: Worker | undefined;
  let offset = frame-edit.segments[index].start;
  let entire = false;
  let ready = false;
  let cancelStill: (()=>void) | undefined;

  function status(message="") { write("panStatus",message); }
  function release(v: HTMLVideoElement | undefined) {
    if (!v?.src) return;
    URL.revokeObjectURL(v.src);
    v.removeAttribute("src");
    v.load();
  }
  function invalidate() {
    release(movie);
    rendered = undefined;
    show("panResult",false);
    status();
  }
  function busy(on: boolean) {
    fields.disabled = on;
    show("panWork",on);
    meter.value = 0;
  }
  function cancel() {
    if (worker) {
      const job = worker;
      worker = undefined;
      job.postMessage(null);
      setTimeout(()=>job.terminate(),500);
    }
    busy(false);
  }
  panel.addEventListener("close",()=>{
    controller.abort();
    cancelStill?.();
    cancel();
    invalidate();
    release(source);
    left.clearRect(0,0,wide.width,wide.height);
    right.clearRect(0,0,tall.width,tall.height);
    pick.replaceChildren();
  },{once:true});

  const shot = () => edit.segments[index];
  const count = () => shot().end-shot().start;
  const takeIndex = () => edit.sources.findIndex(c=>c.id===shot().match!.sourceId);
  const take = () => edit.sources[takeIndex()];
  const limit = () => take().width-cropWidth(take().height);
  const original = () => shot().match!.cropPath?.[offset] ?? shot().match!.cropX!;
  const position = () => {
    const keys = changes.get(index);
    return keys ? panPath(keys,count(),limit())[offset] : original();
  };

  function paint() {
    left.clearRect(0,0,wide.width,wide.height);
    right.clearRect(0,0,tall.width,tall.height);
    if (!ready || !source || source.seeking || source.readyState<2 || source.error) return;
    const start = position(), span = cropWidth(take().height);
    const k = wide.width/take().width;
    left.drawImage(source,0,0,wide.width,wide.height);
    right.drawImage(source,start,0,span,take().height,0,0,tall.width,tall.height);
    left.fillStyle = "rgba(5,8,10,.48)";
    left.fillRect(0,0,start*k,wide.height);
    left.fillRect((start+span)*k,0,wide.width,wide.height);
    left.setLineDash([10,8]);
    left.strokeStyle = "#fff";
    left.lineWidth = 2;
    left.strokeRect(original()*k+1,1,span*k-2,wide.height-2);
    left.setLineDash([]);
    left.strokeStyle = "#bbfc86";
    left.lineWidth = 4;
    left.strokeRect(start*k+2,2,span*k-4,wide.height-4);
  }

  function update() {
    const keys = changes.get(index);
    const here = keys?.has(offset);
    const at = position();
    range("panFrame",offset,count()-1);
    range("panSlider",at,limit());
    x.max = String(limit());
    x.value = String(at);
    button("panPrev").disabled = !offset;
    button("panNext").disabled = offset===count()-1;
    button("panReset").disabled = !keys;
    // Two hand-placed keys for the public example only.
    show("panDemo",!!pack && !keys && take().name==="geese.mp4" && take().width===1280 &&
      count()===63 && shot().match!.sourceStart===52);
    write("panAt",t("Frame ","帧 ")+(shot().start+offset));
    write("panPin",here ? t("Remove key","移除关键帧") : t("Set key","设为关键帧"));
    write("panCount",keys ? t("Keys · ","关键帧 · ")+keys.size : t("Recovered","原取景"));
    const marks = [];
    for (const f of keys?.keys() ?? []) {
      const tick = document.createElement("i");
      tick.style.left = (100*f/Math.max(1,count()-1))+"%";
      marks.push(tick);
    }
    el("panTicks").replaceChildren(...marks);
    paint();
  }
  function seek(to: number) {
    cancelStill?.();
    ready = false;
    offset = Math.min(count()-1,Math.max(0,to));
    if (source) source.currentTime = (shot().match!.sourceStart+offset+.35)/fps;
    update();
  }
  function load() {
    cancelStill?.();
    ready = false;
    release(source);
    const v = source = document.createElement("video");
    v.muted = true;
    v.preload = "auto";
    v.playsInline = true;
    v.onseeked = ()=>{
      if (source!==v || signal.aborted || v.seeking) return;
      cancelStill?.();
      cancelStill = whenPresented(v,shot().match!.sourceStart+offset,fps,()=>{
        ready = true;
        paint();
      });
    };
    v.onerror = ()=>{ if (source===v && panel.open) status(t("Cannot preview this take.","无法预览原片。")); };
    v.onloadedmetadata = ()=>{ if (source===v && panel.open) seek(offset); };
    v.src = URL.createObjectURL(files[takeIndex()+1]);
    update();
  }

  function set(value?:number) {
    if (fields.disabled) return;
    const keys = changes.get(index) ?? new Map<number,number>();
    if (value===undefined) keys.delete(offset);
    else keys.set(offset,Math.max(0,Math.min(limit(),Math.round(value))));
    if (keys.size) changes.set(index,keys);
    else changes.delete(index);
    invalidate();
    update();
  }
  function scope(all:boolean) {
    entire = all && complete;
    button("panOne").setAttribute("aria-pressed",String(!entire));
    button("panAll").setAttribute("aria-pressed",String(entire));
    show("panMlt",entire);
    invalidate();
  }

  pick.replaceChildren();
  edit.segments.forEach((s,i)=>{
    if (complete || i===index) {
      const title = t("Shot ","镜头 ")+String(i+1).padStart(2,"0")+" · "+s.start+"–"+(s.end-1);
      pick.add(new Option(title,String(i),false,i===index));
    }
  });
  pick.addEventListener("change",()=>{
    index = Number(pick.value);
    offset = 0;
    invalidate();
    load();
  },{signal});
  input("panFrame").addEventListener("input",()=>seek(input("panFrame").valueAsNumber),{signal});
  input("panSlider").addEventListener("input",()=>set(input("panSlider").valueAsNumber),{signal});
  x.addEventListener("change",()=>Number.isFinite(x.valueAsNumber) ? set(x.valueAsNumber) : update(),{signal});
  const point = (e:PointerEvent) => {
    const bounds = wide.getBoundingClientRect();
    set((e.clientX-bounds.left)*take().width/bounds.width-cropWidth(take().height)/2);
  };
  wide.addEventListener("pointerdown",e=>{
    if (!e.isPrimary || e.button!==0 || fields.disabled || !ready) return;
    wide.setPointerCapture(e.pointerId);
    if (e.pointerType==="mouse") point(e);
  },{signal});
  for (const event of ["pointermove","pointerup"] as const) {
    wide.addEventListener(event,e=>{
      if (e.isPrimary && wide.hasPointerCapture(e.pointerId) && !fields.disabled && ready) point(e);
    },{signal});
  }
  click("panPrev",()=>seek(offset-1));
  click("panNext",()=>seek(offset+1));
  click("panPin",()=>set(changes.get(index)?.has(offset) ? undefined : position()));
  click("panDemo",()=>{
    if (button("panDemo").hidden) return;
    changes.set(index,new Map([[0,720],[62,680]]));
    invalidate();
    update();
  });
  click("panReset",()=>{ changes.delete(index); invalidate(); update(); });
  click("panOne",()=>scope(false));
  click("panAll",()=>scope(true));
  button("panAll").disabled = !complete;

  click("panStop",()=>{ cancel(); status(t("Cancelled","已取消")); });
  click("panMake",()=>{
    if (worker) return;
    invalidate();
    busy(true);
    const fail = (color=false) => {
      cancel();
      status(color ? t("Use SDR footage with supported colour tags.","请用带有支持的色彩标记的 SDR 素材。")
        : t("Cannot build this clip. Check the original files and try desktop Chrome or Edge.",
          "生成失败，请检查原片并使用桌面版 Chrome 或 Edge。"));
    };
    try {
      const url = URL.createObjectURL(new Blob([RENDER],{type:"text/javascript"}));
      try { worker = new Worker(url); } finally { URL.revokeObjectURL(url); }
      const job = worker;
      job.onerror = ()=>{ if (job===worker) fail(); };
      job.onmessage = ({data})=>{
        if (job!==worker || !panel.open) return;
        if (data.error) return fail(data.error==="RENDER_COLOR");
        if (!(data.movie instanceof Blob)) {
          meter.value = data.ratio;
          return;
        }
        job.terminate();
        worker = undefined;
        busy(false);
        rendered = data.movie as Blob;
        movie.src = URL.createObjectURL(rendered);
        show("panResult",true);
        status(width+" × "+height+" · "+(entire ? edit.reference.frameCount : count())+t(" frames"," 帧"));
        el("panResult").scrollIntoView({block:"nearest"});
      };
      job.postMessage({edit:reframe(edit,changes),files,portrait:{index:entire ? null : index}});
    } catch { fail(); }
  });
  click("panSave",()=>{
    if (rendered) save("SpliceBack-reframed.mp4",rendered,"video/mp4");
  });
  write("panMlt",pack ? t("Shotcut project ZIP","Shotcut 工程 ZIP") : t("Download Shotcut project","下载 Shotcut 工程"));
  click("panMlt",()=>{
    if (!entire) return;
    if (pack) {
      void pack(reframe(edit,changes)).catch(()=>{
        if (!signal.aborted) status(t("Could not save the sample.","样片工程打包失败。"));
      });
      status(t("Extract all files together, then open portrait.mlt in Shotcut.",
        "解压全部文件后，用 Shotcut 打开 portrait.mlt。"));
      return;
    }
    save("SpliceBack-reframed.mlt",toPortraitMlt(reframe(edit,changes)),"application/xml");
    status(t("Open the project next to your original wide takes.",
      "请把工程与横屏原片放在同一个文件夹后打开。"));
  });

  for (const [id,en,cn] of [
    ["panWide","Wide source and crop","原片与取景范围"],["panTall","New portrait crop","新的竖屏取景"],
    ["panShot","Shot","镜头"],["panPrev","Previous frame","上一帧"],["panNext","Next frame","下一帧"],
    ["panFrame","Frame in shot","镜头内帧号"],["panSlider","Crop position","取景位置"],
    ["panX","Left edge in source pixels","原片左边距像素"],
  ]) el(id).setAttribute("aria-label",t(en,cn));
  busy(false);
  scope(false);
  load();
}
