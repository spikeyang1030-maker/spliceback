import { applyMotion, canRefine, motionOffers } from "./core/motion-review.ts";
import type { MotionPick } from "./core/motion-search.ts";
import { applyAdditions, proposeAdditions, type Offer } from "./core/add-takes.ts";
import { cropWidth } from "./core/portrait-geometry.ts";
import { needsReview } from "./core/review.ts";
import { nameKey, validName } from "./core/session.ts";
import { clock, MAX_SOURCES } from "./core/timing.ts";
import type { Clip, Edit } from "./core/types.ts";
import { addTakes, currentEdit } from "./editor.ts";
import { sampleMedia, wideExercise } from "./sample.ts";
import { button, dialog, el, explain, input, range, show, t, video, write } from "./view.ts";
import type { Project } from "./workspace.ts";

declare const WORKER_SOURCE: string;

let dispose: (() => void) | undefined;

export function showAddTakes(project:Project, moving=false) {
  const edit = currentEdit();
  if (!edit.portrait || !(edit.segments.some(needsReview) || (moving && edit.segments.some(canRefine)))) return;
  dispose?.();
  const modal = dialog("fillDialog"), apply = button("fillApply");
  const chooser = input("extraTakes"), existing = el<HTMLSelectElement>("fillExisting");
  const list = el("fillList"), bar = el<HTMLProgressElement>("fillBar");
  const left = video("fillPortrait"), right = video("fillWide"), all = input("fillAll");
  const demo = !moving && project.sample && wideExercise() && !edit.sources.some(s=>s.name==="geese.mp4");
  write("fillTitle", moving ? t("Track moving crops","查找移动取景") : t("Add missing takes","补入缺失原片"));
  show("motionSteps",moving);
  show("motionGuide",moving);
  show("framingGuide",false);
  write("fillApply",t("Link selected","补入勾选片段"));
  show("fillGuide",!moving);
  const gap = edit.segments.reduce((n,s)=>n+(needsReview(s) ? s.end-s.start : 0),0);
  const fps = edit.reference.fps;
  const urls = new Map<File,string>();
  let worker:Worker | undefined, script = "";
  const active = () => modal.open && currentEdit() === edit && left.isConnected;

  function stop() {
    worker?.terminate();
    worker = undefined;
    if (script) URL.revokeObjectURL(script);
    script = "";
    show("fillBar",false);
  }

  function clear() {
    stop();
    for (const player of [left,right]) {
      player.removeAttribute("src");
      player.load();
    }
    for (const url of urls.values()) URL.revokeObjectURL(url);
    urls.clear();
    apply.disabled = true;
    apply.onclick = all.onchange = input("fillProbe").oninput = null;
    button("motionFirst").onclick = button("motionLast").onclick = null;
    list.replaceChildren();
    write("fillError","");
    show("fillResults",false);
    show("fillAgain",false);
    show("fillApply",false);
  }

  function choose() {
    clear();
    show("fillChooser",true);
    show("fillDrop",!project.sample);
    write("fillNote",t(gap+" unresolved frames. Existing links and kept shots stay in place.",
      gap+" 帧待确认。已关联和已决定沿用成片的镜头会保留。"));
  }

  function fail(code:string, file="") {
    if (demo || moving) {
      clear();
      write("fillNote",t("No changes made.","时间线没有改动。"));
    } else choose();
    write("fillError",[file,explain(code)].filter(Boolean).join(" · "));
  }

  function seek(player:HTMLVideoElement, file:File, frame:number) {
    let url = urls.get(file);
    if (!url) {
      url = URL.createObjectURL(file);
      urls.set(file,url);
    }
    if (player.src !== url) player.src = url;
    player.currentTime = (frame+.35)/fps;
  }

  function present(fresh:Edit, files:File[], reuse:boolean, picks?:(MotionPick|null)[]) {
    if (moving!==!!picks) throw new Error("DATA");
    const tracking = picks && motionOffers(edit,picks);
    const offers = tracking ?? proposeAdditions(edit,fresh,reuse);
    show("fillAgain",!demo && !moving);
    if (!offers.length) {
      write("fillNote",moving ? t("No new links or clear changes in framing. Nothing changed.",
        "没有找到新的关联或明显的取景变化。时间线没有改动。") :
        t("No clear match in the unresolved frames. Nothing changed.",
        "待确认的位置没有可靠匹配，时间线没有改动。"));
      button(demo || moving ? "fillClose" : "fillAgain").focus();
      return;
    }
    const total = offers.reduce((n,o)=>n+o.end-o.start,0);
    write("fillNote",t("Up to "+total+" of "+gap+" unresolved frames could be linked.",
      "待确认的 "+gap+" 帧中，最多可补回 "+total+" 帧。"));
    show("fillResults",true);
    show("fillApply",true);
    show("fillBulk",!moving && offers.length>1);
    show("preserveLabel",!!tracking?.some(o=>o.parts>1));
    input("preserveCuts").checked=false;
    const refinements = tracking?.filter(o=>o.framingOnly).length ?? 0;
    if (refinements) {
      const links = offers.length-refinements;
      write("fillNote",links ? t(links+" new links · "+refinements+" framing updates. Review each suggestion.",
        links+" 处可补入原片，"+refinements+" 处可只更新取景框。请逐项核对。") :
        t("Review the moving box on each linked shot before accepting.",
          "拖动滑块，核对绿框是否跟随竖屏画面。勾选要更新的镜头。"));
      write("fillApply",links ? t("Apply selected","应用勾选项") : t("Update framing","更新取景框"));
      show("motionGuide",links>0);
      show("framingGuide",true);
    } else if (moving) write("fillNote",t(offers.length+" suggested ranges · "+total+" of "+gap+" unresolved frames. Check each before linking.",
      offers.length+" 个候选区间，覆盖 "+gap+" 帧待确认画面中的 "+total+" 帧。请逐段核对。"));
    const selected = new Set<number>(), boxes:HTMLInputElement[] = [];
    const sources = new Map(fresh.sources.map((s,i)=>[s.id,{clip:s,file:files[i]}]));
    const sizes = new Set<string>();
    const size = (s:Clip)=>s.width+"×"+s.height;
    for (const s of edit.segments) {
      if (s.match) sizes.add(size(edit.sources.find(c=>c.id===s.match!.sourceId)!));
    }
    function update() {
      const nextSizes = new Set(sizes);
      let frames = 0;
      for (const i of selected) {
        const {start,end,match} = offers[i];
        frames += end-start;
        nextSizes.add(size(sources.get(match.sourceId)!.clip));
      }
      all.checked = selected.size === offers.length;
      all.indeterminate = selected.size > 0 && !all.checked;
      apply.disabled = !selected.size;
      write("fillCount",t(frames+" frames selected","已选 "+frames+" 帧"));
      show("fillWarning",nextSizes.size>1 && !!selected.size);
      write("fillWarning",t("Different take sizes will disable wide MP4 and landscape project exports.",
        "所选原片的尺寸不一致，补入后将无法生成横屏 MP4 或横屏工程。"));
    }
    let current:Offer;
    function preview(n:number) {
      const {start,end,match} = current;
      const {clip,file} = sources.get(match.sourceId)!;
      range("fillProbe",n,end-start-1);
      write("fillAt",t("Edit "+(start+n)+" · Take "+(match.sourceStart+n),
        "成片 "+(start+n)+" · 原片 "+(match.sourceStart+n)));
      seek(left,project.files[0],start+n);
      seek(right,file,match.sourceStart+n);
      const crop = el("fillCrop"), x=match.cropPath?.[n] ?? match.cropX;
      crop.hidden = x===undefined;
      if (x!==undefined) {
        if (moving) {
          write("motionX",x+" px");
          const cursor = el("motionCursor");
          const at = String(1+398*n/(end-start-1));
          cursor.setAttribute("x1",at);
          cursor.setAttribute("x2",at);
          button("motionFirst").disabled=n===0;
          button("motionLast").disabled=n===end-start-1;
        }
        crop.style.left = 100*x/clip.width+"%";
        crop.style.width = 100*cropWidth(clip.height)/clip.width+"%";
      }
    }
    function focusOffer(i:number) {
      if (current === offers[i]) return;
      current = offers[i];
      list.querySelector(".current")?.classList.remove("current");
      list.children[i].classList.add("current");
      if (moving) {
        const path=current.match.cropPath!;
        const low=Math.min(...path), span=Math.max(...path)-low;
        el("motionLine").setAttribute("d",path.map((x,n)=>
          (n?"L":"M")+(1+398*n/(path.length-1)).toFixed(1)+" "+(span ? 36-32*(x-low)/span : 20).toFixed(1)).join(" "));
        // Each endpoint disables its own button. Keep arrow keys on the scrubber.
        const endpoint=(n:number)=>{
          input("fillProbe").focus({preventScroll:true});
          preview(n);
        };
        button("motionFirst").onclick=()=>endpoint(0);
        button("motionLast").onclick=()=>endpoint(path.length-1);
      }
      preview(0);
    }
    for (const [i,o] of offers.entries()) {
      const row = document.createElement("li"), check = document.createElement("input");
      const inspect = document.createElement("button"), timing = document.createElement("span");
      const title = document.createElement("b"), count = document.createElement("span");
      const {clip} = sources.get(o.match.sourceId)!;
      const length = o.end-o.start;
      timing.textContent = clock(o.start,fps);
      title.textContent = clip.name+" · "+t("in ","入点 ")+o.match.sourceStart;
      count.textContent = length+t(" frames"," 帧");
      const parts=tracking?.[i].parts;
      const framing=tracking?.[i].framingOnly;
      if (framing) count.textContent+=" · "+t("Framing only","仅更新取景框");
      if (parts && parts>1) count.textContent+=" · "+t((parts-1)+" cuts inside","跨 "+(parts-1)+" 个旧切点");
      inspect.append(timing,title,count);
      inspect.onclick = () => focusOffer(i);
      check.type = "checkbox";
      check.setAttribute("aria-label",(framing ? t("Update framing for ","更新取景框 ") : t("Link ","补入 "))+clip.name+" · "+timing.textContent);
      check.onchange = () => {
        if (check.checked) selected.add(i);
        else selected.delete(i);
        focusOffer(i);
        update();
      };
      boxes.push(check);
      row.append(check,inspect);
      list.append(row);
    }
    all.onchange = () => {
      selected.clear();
      boxes.forEach((box,i) => {
        box.checked = all.checked;
        if (all.checked) selected.add(i);
      });
      update();
    };
    input("fillProbe").oninput = () => preview(input("fillProbe").valueAsNumber);
    apply.onclick = () => {
      if (!active() || !selected.size) return;
      // The last trim or save baseline can still refer to a take removed
      // by Undo. Never reuse its ID for a different file.
      try {
        const reserved = project.edit.sources.map(s=>s.id);
        const next = picks ? applyMotion(edit,picks,selected,input("preserveCuts").checked) :
          applyAdditions(edit,fresh,selected,reuse,reserved);
        addTakes(next,files);
        modal.close();
        // Arrow keys should inspect the result. A second Enter must not undo it.
        input("playhead").focus({preventScroll:true});
        input("playhead").scrollIntoView({block:"nearest",inline:"nearest"});
      } catch (error) { write("fillError",explain((error as Error).message)); }
    };
    update();
    focusOffer(0);
    list.scrollTop = 0;
    boxes[0].focus({preventScroll:true});
  }

  function scan(files:File[], reuse=false) {
    if (!active() || worker || !files.length || (project.sample && !demo && !reuse)) return;
    if (!reuse) {
      if (edit.sources.length + files.length > MAX_SOURCES) return fail("COUNT");
      const names = new Set(project.files.map(f=>nameKey(f.name)));
      for (const file of files) {
        if (!validName(file.name)) return fail("NAME",file.name);
        if (names.has(nameKey(file.name))) return fail("DUPLICATE",file.name);
        names.add(nameKey(file.name));
      }
    }
    clear();
    show("fillChooser",false);
    show("fillBar",true);
    bar.value = 0;
    write("fillNote",t("Reading the vertical edit…","正在读取竖屏成片…"));
    try {
      script = URL.createObjectURL(new Blob([WORKER_SOURCE],{type:"text/javascript"}));
      const task = worker = new Worker(script);
      task.onerror = () => { if (active() && worker===task) fail("BROWSER"); };
      task.onmessage = ({data}) => {
        if (!active() || worker !== task) return;
        switch (data.type) {
          case "tracking":
            bar.value=data.p;
            write("fillNote",data.p<.7 ? t("Reading local footage…","正在读取本机素材…") :
              t("Checking the crop in every frame…","正在逐帧核对取景位置…"));
            break;
          case "motion":
            stop();
            try { present(edit,files,true,data.picks); }
            catch (e) { fail((e as Error).message); }
            break;
          case "decode":
            bar.value = .85*((data.step??0)+data.p)/data.total;
            if (data.index) write("fillNote",t("Searching ","正在查找 ")+files[data.index-1].name);
            break;
          case "match":
            bar.value = .85+.14*data.p;
            write("fillNote",t("Checking placements…","正在核对入点…"));
            break;
          case "error": fail(data.message,data.file); break;
          case "done":
            stop();
            try { present(data.edit,files,reuse); }
            catch (e) { fail((e as Error).message); }
        }
      };
      task.postMessage(moving ? {files:project.files,edit,motion:true} :
        {files:[project.files[0],...files],portrait:true,scanRate:fps});
    } catch { fail("BROWSER"); }
  }

  const drop = el("fillDrop");
  dispose = () => {
    clear();
    existing.replaceChildren();
    chooser.onchange = drop.ondrop = drop.ondragover = drop.ondragleave = null;
    button("fillRescan").onclick = button("fillAgain").onclick = modal.onclose = null;
    dispose = undefined;
  };
  modal.onclose = () => {
    if (modal.open) return;
    dispose?.();
    // A deep link opens the dialog before the user has focused a control.
    if (modal.isConnected && currentEdit()===edit && document.activeElement===document.body) {
      button(moving ? "findMotion" : "addTakes").focus();
    }
  };
  drop.classList.remove("over");
  if (!moving && !project.sample) {
    chooser.onchange = () => { scan(Array.from(chooser.files??[])); chooser.value=""; };
    drop.ondragover = e => { e.preventDefault(); drop.classList.add("over"); };
    drop.ondragleave = () => drop.classList.remove("over");
    drop.ondrop = e => {
      e.preventDefault();
      drop.classList.remove("over");
      scan(Array.from(e.dataTransfer?.files??[]));
    };
  }
  for (const clip of edit.sources) existing.add(new Option(clip.name));
  existing.selectedIndex = edit.sources.length-1;
  button("fillRescan").onclick = () => scan([project.files[existing.selectedIndex+1]],true);
  button("fillAgain").onclick = choose;
  choose();
  modal.showModal();
  if (moving) scan(project.files.slice(1),true);
  else if (demo) scan(sampleMedia().filter(f=>f.name==="geese.mp4"));
}
