import { MAX_ORDERED_SHOTS as maxShots, type ShotLayout } from "./core/scene-progress.ts";
import { movieLimit } from "./core/recut.ts";
import { splitMovie } from "./core/scenes.ts";
import type { Clip, Still } from "./core/types.ts";
import { button, el, save, show, t, video, write } from "./view.ts";

declare const RENDER: string;

/** The cut editor stays on the original movie's clock. Reordering gets
 * its own undo stack and never modifies the reviewed boundaries. */
export function shotOrder(file: File, reference: Clip, stills: Still[], signal: AbortSignal,
                          getCuts: () => number[], position: () => number, audioNote: () => void) {
  const wrap=el("orderCards"), player=video("orderVideo");
  const progress=el<HTMLProgressElement>("orderProgress");
  const listen=(id:string, run:()=>void)=>button(id).addEventListener("click",run,{signal});
  const limit=movieLimit(reference,reference);
  const undo: {from:number;to:number}[]=[];
  let order:number[]|undefined, selected=0, dragged:number|undefined;
  let task: Worker|undefined, movie:Blob|undefined;
  const changed=()=>!!order?.some((id,i)=>id!==i);
  const title=el("sceneTitle").textContent!;

  function release() {
    task?.terminate();
    task=undefined;
    if (movie) {
      const url=player.src;
      player.pause();
      player.removeAttribute("src");
      player.load();
      URL.revokeObjectURL(url);
      movie=undefined;
    }
  }
  function hint() {
    if (limit==="RENDER_SIZE") return t("For MP4 use even dimensions up to 1920 × 1080 in area. You can still export the timeline.",
      "导出 MP4 需要偶数宽高，像素总数不超过 1920 × 1080。仍可下载工程。");
    if (limit) return t("For MP4 use up to 2 minutes at 1–60 fps. You can still export the timeline.",
      "导出 MP4 最长 2 分钟，每秒 1 至 60 帧。仍可下载工程。");
    return changed() ? t("Preview the new order here. The MP4 contains picture only.",
      "生成后可以直接播放新顺序。MP4 只有画面。") :
      t("Drag a shot or use the buttons. The cards keep the original shot and frame numbers.",
        "拖动镜头，或点「移到开头」。卡片保留原镜头编号和帧号。");
  }
  function output(message=hint()) {
    show("orderProgress",!!task);
    show("orderCancel",!!task);
    show("orderRender",!task && !movie && !limit);
    show("orderSave",!!movie);
    show("orderWatch",!!movie);
    write("orderHint",message);
  }
  function clear() {
    release();
    dragged=undefined;
    wrap.replaceChildren();
    order=undefined;
    undo.length=0;
    write("sceneTitle",title);
    show("orderWork",false);
    show("sceneReview",true);
    show("orderReset",false);
    show("sceneError",false);
    show("sceneDiscard",false);
  }
  clear();
  signal.addEventListener("abort",clear,{once:true});

  function choose(index:number, focus=false) {
    if (!order) return;
    selected=index;
    for (const [i,node] of [...wrap.children].entries()) {
      node.setAttribute("aria-pressed",String(i===index));
    }
    const card=wrap.children[index] as HTMLButtonElement;
    if (focus) card.focus({preventScroll:true});
    if (card.offsetTop<wrap.scrollTop || card.offsetTop+card.offsetHeight>wrap.scrollTop+wrap.clientHeight) {
      wrap.scrollTop=card.offsetTop;
    }
    write("orderSummary",t("Shot "+(order[index]+1)+" · Position "+(index+1)+" of "+order.length,
      "原镜头 "+(order[index]+1)+" · 现排第 "+(index+1)+" 位，共 "+order.length+" 段"));
    button("orderEarlier").disabled=button("orderFirst").disabled=index===0;
    button("orderLater").disabled=index===order.length-1;
    button("orderUndo").disabled=!undo.length;
    show("orderReset",false);
    show("sceneDiscard",false);
  }
  function move(from:number,to:number,remember=true) {
    if (!order || from===to || to<0 || to>=order.length) return;
    if (remember) {
      undo.push({from,to});
      if (undo.length>50) undo.shift();
    }
    release();
    order.splice(to,0,...order.splice(from,1));
    const node=wrap.children[from];
    node.remove();
    wrap.insertBefore(node,wrap.children[to]??null);
    choose(to);
    output();
    audioNote();
    show("sceneError",false);
  }
  function availability() {
    const n=getCuts().length+1;
    show("sceneReorder",!order && n>=2);
    button("sceneReorder").disabled=n>maxShots;
    write("sceneReorder",n>maxShots ? t("Reorder up to 256 shots","重排最多支持 256 段") :
      t("Reorder shots →","重排镜头 →"));
  }
  function dropTarget(card:HTMLButtonElement) {
    // External file drops are not shot moves. Keep the drag state in
    // this view, and don't include a filename or any video data in it.
    card.draggable=true;
    const index=()=>[...wrap.children].indexOf(card);
    card.ondragstart=e=>{
      if (!e.dataTransfer) return;
      dragged=index();
      e.dataTransfer.effectAllowed="move";
      e.dataTransfer.setData("text/plain",String(dragged+1));
      choose(dragged);
    };
    function done() {
      dragged=undefined;
      wrap.querySelectorAll(".target").forEach(c=>c.classList.remove("target"));
    }
    card.ondragend=done;
    card.ondragover=e=>{
      if (dragged===undefined || !e.dataTransfer) return;
      e.preventDefault();
      card.classList.toggle("target",dragged!==index());
      e.dataTransfer.dropEffect="move";
    };
    card.ondragleave=()=>card.classList.remove("target");
    card.ondrop=e=>{
      e.preventDefault();
      if (dragged===undefined) return;
      move(dragged,index());
      done();
      card.focus({preventScroll:true});
    };
  }
  function start(layout?: ShotLayout) {
    const {segments}=splitMovie(reference,getCuts());
    if (segments.length<2 || segments.length>maxShots) return;
    order=layout?.order.slice() ?? segments.map((_,i)=>i);
    for (const i of order) {
      const {start,end}=segments[i];
      const card=document.createElement("button");
      const canvas=document.createElement("canvas");
      canvas.width=192;
      canvas.height=108;
      const g=canvas.getContext("2d")!;
      // Never show a neighbouring shot when thumbnails are sparse.
      const mid=(start+end-1)/2;
      const frame=stills.filter(s=>s.frame>=start && s.frame<end)
        .sort((a,b)=>Math.abs(a.frame-mid)-Math.abs(b.frame-mid))[0];
      if (frame) {
        const tile=document.createElement("canvas");
        const {width,height}=reference;
        tile.width=frame.image.width;
        tile.height=frame.image.height;
        tile.getContext("2d")!.putImageData(frame.image,0,0);
        const scale=Math.min(192/width,108/height);
        g.drawImage(tile,(192-width*scale)/2,(108-height*scale)/2,width*scale,height*scale);
      } else {
        g.fillStyle="#bcc3cc";
        g.textAlign="center";
        g.font="13px sans-serif";
        g.fillText(t("No thumbnail","无缩略图"),96,58);
      }
      const label=document.createElement("b"), timing=document.createElement("span");
      label.textContent=t("Shot ","镜头 ")+String(i+1).padStart(2,"0");
      timing.textContent="#"+start+" – #"+(end-1);
      card.append(canvas,label,timing);
      dropTarget(card);
      card.addEventListener("click",()=>choose(order!.indexOf(i)));
      wrap.append(card);
    }
    show("sceneReview",false);
    show("orderWork",true);
    show("sceneReorder",false);
    show("sceneError",false);
    write("sceneTitle",t("One video · "+order.length+" shots to reorder","一条视频 · "+order.length+" 个镜头，重新排列"));
    choose(layout?.selected ?? segments.findIndex(s=>s.end>position()),true);
    output();
    audioNote();
  }
  listen("sceneReorder",()=>start());
  listen("orderEarlier",()=>move(selected,selected-1));
  listen("orderLater",()=>move(selected,selected+1));
  listen("orderFirst",()=>move(selected,0));
  listen("orderUndo",()=>{
    const previous=undo.pop();
    if (previous) move(previous.to,previous.from,false);
  });
  function back() {
    clear();
    availability();
    audioNote();
    button("sceneReorder").focus();
  }
  listen("orderBack",()=>{
    if (!changed()) { back(); return; }
    show("sceneDiscard",false);
    show("orderReset",true);
    button("orderStay").focus();
  });
  listen("orderStay",()=>{ show("orderReset",false); button("orderBack").focus(); });
  listen("orderLeave",back);
  listen("orderCancel",()=>{ release(); output(); button("orderRender").focus(); });
  listen("orderSave",()=>{ if (movie) save("SpliceBack-reordered.mp4",movie,"video/mp4"); });
  function failure() {
    release();
    output(t("Could not make an MP4 in this browser. You can still download the timeline.",
      "此浏览器未能生成 MP4，仍可下载时间线。"));
    button("orderRender").focus();
  }
  listen("orderRender",()=>{
    if (!order || task || limit) return;
    release();
    try {
      const edit=splitMovie(reference,getCuts(),order);
      const url=URL.createObjectURL(new Blob([RENDER],{type:"text/javascript"}));
      try { task=new Worker(url); } finally { URL.revokeObjectURL(url); }
      const run=task;
      progress.value=0;
      show("orderReset",false);
      show("sceneDiscard",false);
      output(t("Making a silent preview…","正在生成静音预览…"));
      button("orderCancel").focus();
      run.onerror=()=>{ if (task===run) failure(); };
      run.onmessage=({data})=>{
        if (task!==run) return;
        if (typeof data.ratio==="number") { progress.value=data.ratio; return; }
        if (!(data.movie instanceof Blob)) { failure(); return; }
        release();
        movie=data.movie;
        player.src=URL.createObjectURL(data.movie);
        output(t("Watch the new order. Move a shot to make another version.",
          "播放检查新顺序。挪动镜头后可以重新生成。"));
        player.focus();
        void player.play().catch(()=>{ /* Native video controls are available. */ });
      };
      run.postMessage({edit,files:[file],split:true});
    } catch { failure(); }
  });
  const layout=():ShotLayout|null=>order ? {order,selected} : null;
  const hasPreviewOrUndo=()=>!!(task || movie || undo.length);
  return {availability,changed,current:()=>order,layout,start,clear,hasPreviewOrUndo};
}
