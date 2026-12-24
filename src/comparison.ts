import { comparisonPlan } from "./core/comparison.ts";
import type { Edit } from "./core/types.ts";
import { button, dialog, el, save, show, t, write } from "./view.ts";

declare const VIEWER: {js:string; css:string; license:string};
declare const RENDER: string;
type Plan = NonNullable<ReturnType<typeof comparisonPlan>>;

// Only the new silent video and its local frame grid enter the document.
// Even filenames or an edit-wide playhead could disclose an unrelated shot.
function documentFor({offsets, cuts, fps}: Plan, data: string) {
  const zh = t("en","zh") === "zh";
  return `<!doctype html>
<html lang="${zh ? "zh-CN" : "en"}">
<head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; media-src data: blob:; base-uri 'none'; form-action 'none'">
<title>SpliceBack</title>
<!--${VIEWER.license}-->
<style>${VIEWER.css}</style></head>
<body><main id="app"></main>
<script type="application/json" id="timing">${JSON.stringify({offsets,cuts,fps,zh})}</script>
<video id="film" muted playsinline preload="auto" hidden src="${data}"></video>
<script>${VIEWER.js.replace(/<\/script/gi,"<\\/script")}</script>
</body></html>`;
}

export function showComparison(edit: Edit, files: File[], frame: number) {
  const panel = dialog("comparison");
  // A hidden iframe still navigates each time the review pane is attached.
  // Create the preview off the page and attach it only after encoding.
  const player = document.createElement("iframe");
  player.id = "comparePreview";
  player.title = t("Interactive comparison","互动对照预览");
  player.sandbox.add("allow-scripts");
  const meter = el<HTMLProgressElement>("compareMeter");
  const shot = button("compareShot"), all = button("compareAll");
  const index = edit.segments.findIndex(s=>s.start<=frame && frame<s.end);
  const single = comparisonPlan(edit,index), whole = comparisonPlan(edit,null);
  let scope: number | null = index;
  let job: Worker | undefined, reader: FileReader | undefined, page: Blob | undefined;

  function status(text: string) { write("compareStatus",text); }
  function controls(busy: boolean) {
    shot.disabled = busy;
    all.disabled = busy || !whole || edit.segments.length === 1;
    show("compareWorking",busy);
    show("compareStart",!busy && !page);
    show("compareSave",!!page);
  }
  function reset() {
    if (job) {
      const worker = job;
      job = undefined;
      worker.onmessage = worker.onerror = null;
      worker.postMessage(null);
      setTimeout(()=>worker.terminate(),500);
    }
    if (reader) {
      reader.onload = reader.onerror = null;
      reader.abort();
      reader = undefined;
    }
    page = undefined;
    player.remove();
    player.removeAttribute("srcdoc");
    controls(false);
  }
  function choose(i: number | null) {
    reset();
    scope = i;
    const plan = i === null ? whole : single;
    shot.setAttribute("aria-pressed",String(i!==null));
    all.setAttribute("aria-pressed",String(i===null));
    button("compareStart").disabled = !plan;
    const needs = t("Link every selected shot with a known crop. Use a portrait edit up to 1080p and 16:9 takes up to 1080p or 3840×2160. Limit the selection to 30 seconds and 60 fps.",
      "所选镜头须关联原片并有取景位置。竖屏成片最高 1080p，16:9 原片可用 1080p 及以下或 3840×2160。最长 30 秒，最高 60 帧每秒。");
    write("compareRange",plan ? t("Frames ","成片帧 ")+plan.start+" – "+(plan.start+plan.frameCount-1)+
      " · "+(plan.frameCount / plan.fps).toFixed(2)+t(" s"," 秒") : needs);
    status(plan && !whole ? t("Entire edit unavailable. ","无法导出整片。")+needs : "");
  }

  function fail(reason: string) {
    reset();
    status(reason === "RENDER_COLOR"
      ? t("Use SDR footage with supported colour tags.","请用带有支持的色彩标记的 SDR 素材。")
      : t("Could not build the preview. Check the footage and try desktop Chrome or Edge.",
          "生成失败，请检查素材，再用桌面版 Chrome 或 Edge 重试。"));
  }
  write("compareShot",t("Shot ","当前镜头 ")+String(index+1).padStart(2,"0"));
  shot.onclick = ()=>{ if (scope!==index) choose(index); };
  all.onclick = ()=>{ if (scope!==null) choose(null); };
  button("compareCancel").onclick = ()=>{
    reset();
    status(t("Cancelled","已取消"));
  };
  button("compareSave").onclick = ()=>{
    if (page) save("SpliceBack-comparison.html",page,"text/html;charset=utf-8");
  };
  button("compareStart").onclick = ()=>{
    const plan = scope === null ? whole : single;
    if (!plan || job || reader) return;
    controls(true);
    meter.value = 0;
    status(t("Rendering on this device…","正在本机生成…"));
    try {
      const url = URL.createObjectURL(new Blob([RENDER],{type:"text/javascript"}));
      try { job = new Worker(url); } finally { URL.revokeObjectURL(url); }
      const worker = job;
      worker.onerror = ()=>{ if (job===worker) fail(""); };
      worker.onmessage = ({data})=>{
        if (job!==worker || !panel.open) return;
        if (data.error) return fail(data.error);
        if (!(data.movie instanceof Blob)) {
          meter.value = data.ratio;
          return;
        }
        worker.terminate();
        job = undefined;
        const file = reader = new FileReader();
        file.onerror = ()=>fail("");
        file.onload = ()=>{
          if (file!==reader || !panel.open) return;
          reader = undefined;
          const html = documentFor(plan,String(file.result));
          page = new Blob([html],{type:"text/html"});
          player.srcdoc = html;
          el("compareWorking").before(player);
          controls(false);
          status((page.size/1048576).toFixed(2)+t(" MiB · Drag to check both sides."," MiB · 拖动滑块检查两侧画面。"));
          player.scrollIntoView({block:"nearest"});
        };
        file.readAsDataURL(data.movie);
      };
      worker.postMessage({edit,files,comparison:{index:scope}});
    } catch { fail(""); }
  };
  panel.onclose = reset;
  choose(index);
  panel.showModal();
}
