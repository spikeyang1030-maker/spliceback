import { findCuts } from "./scenes.ts";
import { chooseEdit, type Prepared } from "./choose-edit.ts";
import { demoExtension } from "./core/demo-extension.ts";
import { portraitMltPlan } from "./core/portrait-mlt.ts";
import { showAddTakes } from "./add-takes.ts";
import { showReframe } from "./reframe.ts";
import { showComparison } from "./comparison.ts";
import { showRoughCut } from "./rough-cut.ts";
import { hasSample, sampleMedia, wideExercise } from "./sample.ts";
import { nameKey, validName } from "./core/session.ts";
import { MAX_SOURCES } from "./core/timing.ts";
import { checkFootage, portraitInSet, type FileInfo } from "./core/footage.ts";
import { showFootage } from "./footage.ts";
import { activate, onReviewReady, trim, unsaved, type Project } from "./workspace.ts";
import { zipSync, strToU8 } from "fflate";
import { needsReview, reviewCounts } from "./core/review.ts";
import { enableProjects } from "./projects.ts";
import { mixForExport, setMix, updateSound } from "./sound.ts";
import { originalSizePlan, toCsv, toMlt, toOtio, toPortraitMlt, toXmeml } from "./core/export.ts";
import { reviewAt, joinInput, receiveJoins, changed, currentEdit, currentFrame, jump, markSaved, openEdit, redraw, releaseMedia, sampleOpen } from "./editor.ts";
import { button, dialog, el, explain, input, save, show, t, translate, video, write } from "./view.ts";

declare const WORKER_SOURCE: string;
declare const MEDIA_LICENSE: string;
declare const SINGLE_CLIP: {name:string,data:string} | null;
declare const FIND_SET: {name:string,data:string}[] | null;

const movingDemo = wideExercise() && new URLSearchParams(location.search).get("track")==="1";
const findGeese = !movingDemo && wideExercise() && new URLSearchParams(location.search).get("find")==="geese";
const panDemo = wideExercise() && !movingDemo && !findGeese && new URLSearchParams(location.search).get("reframe")==="1";
const local = !hasSample();
let loaded: Project | undefined;
let reference: File | undefined;
let sources: File[] = [];
let task: Worker | null = null;
let workerUrl = "";
let failure: { code: string, file: string } | null = null;
const checked = new Map<File, FileInfo>();
let previousTakes: File[] | undefined;
let checkWarning = false;
let inspecting = false;

async function sampleZip(portrait = false, draft?: Project["edit"]) {
  if (!loaded?.sample) return;
  const edit = portrait ? draft ?? currentEdit() : null;
  const plan = edit && portraitMltPlan(edit);
  if (portrait && !plan) return;
  const mix = portrait && !draft && mixForExport();
  const project = edit ? toPortraitMlt(edit, "", mix) : "";
  // A complete silent recovery can be opened without the finished movie.
  const files = plan && !plan.referenceFrames && !mix ? loaded.files.slice(1) : loaded.files;
  const media = await Promise.all(files.map(async f => [f.name, new Uint8Array(await f.arrayBuffer())] as const));
  const entries = {...Object.fromEntries(media), "LICENSE.txt": strToU8(MEDIA_LICENSE),
    ...(plan ? {"portrait.mlt": strToU8(project), "README.txt": strToU8(
      `SpliceBack | Editable portrait framing
Extract the whole folder and open portrait.mlt in Shotcut.
Click the V1 track header. In Filters, select Size, Position & Rotate.
Use Keyframes to inspect a pan. Save a copy before changing the framing.
Keys stay at their timeline positions. Realign them if you move shots.
${plan.moving} moving shots, ${plan.keyframes} position keys, ${plan.fixed} fixed shots.
Frames using the finished picture: ${plan.referenceFrames}. Finished mix on A1: ${mix ? "yes" : "no"}.
Positions are estimates. See LICENSE.txt for footage credits.

SpliceBack | 可编辑的竖屏取景
解压整个文件夹，用 Shotcut 打开 portrait.mlt。
点击 V1 轨道左侧的轨道头，在滤镜里选择「大小、位置和旋转」。
打开「关键帧」查看移动轨迹，修改取景前请先另存工程。
关键帧固定在时间线上。挪动镜头后，请同步调整关键帧。
${plan.moving} 个移动镜头，${plan.keyframes} 个位置关键帧，${plan.fixed} 个固定镜头。
沿用成片画面 ${plan.referenceFrames} 帧。A1 ${mix ? "包含" : "不含"}成片混音。
取景位置为估计值。素材来源见 LICENSE.txt。

https://github.com/spikeyang1030-maker/spliceback
Developed with OpenAI Codex.
`)} : {})};
  const zip = zipSync(entries, {level: 0, mtime: new Date(2026, 0, 1)});
  save(draft ? "SpliceBack-reframed.zip" : project ? "SpliceBack-portrait.zip" : "SpliceBack-demo.zip", new Uint8Array(zip), "application/zip");
}

function stop() {
  inspecting = false;
  task?.terminate();
  task = null;
  if (workerUrl) URL.revokeObjectURL(workerUrl);
  workerUrl = "";
}
function state() {
  const busy = !!task;
  const ready = !busy && !!currentEdit();
  show("loading", busy);
  show("notice", !!failure);
  show("workspace", ready);
  if (local) {
    // Use the same controls for the initial page and the replacement dialog.
    // Keep them mounted while a saved project is being selected or dismissed.
    const first = !loaded && !busy;
    document.body.classList.toggle("starting", first);
    show("launch", first);
    show("setDrop", first);
    show("singleRow",first);
    show("singleAgain",!!SINGLE_CLIP);
    show("singleLink",!SINGLE_CLIP && location.hostname==="spikeyang1030-maker.github.io");
    el<HTMLAnchorElement>("singleLink").hash=t("en","zh");
    show("setExample", first && (!!FIND_SET || location.hostname==="spikeyang1030-maker.github.io"));
    show("trySet",!!FIND_SET);
    show("findExample",!FIND_SET);
    el<HTMLAnchorElement>("findExample").hash = t("en","zh");
    const container = el(first ? "launch" : "input");
    if (!container.contains(el("selection"))) container.append(el("selection"));
    if (first) {
      write("introHint", t("Open a finished video to find its cuts. Include original takes to recover the source frames. Your video stays on this device.",
        "用一条成片找出剪点。有原片时，还能找回每段镜头的来源。视频留在本机。"));
      fileLabels();
    }
  }
  button("export").disabled = !ready;
  button("rough").disabled = !ready;
  button("reframeOpen").disabled = !ready;
  button("compareExport").disabled = !ready;
  button("goCut").disabled = !ready || currentEdit().segments.some(s => !s.match);
  button("open").disabled = busy;
  button("lang").disabled = busy;
  if (failure) {
    const active = currentEdit()?.reference.name;
    write("error", [failure.file, explain(failure.code),
      active && t("Still open · " + active, "保留原项目 · " + active)].filter(Boolean).join("  "));
  }
  document.body.dataset.state = failure ? "error" : busy ? "loading" : ready ? "ready" : checkWarning ? "error" : "empty";
}
function recover(files: File[], sample: boolean, session?: Pick<Project,"edit"|"frame"|"trims">,
                 {confirmed = false, rescan = false, checkOnly = false, prepared}:
                   {confirmed?:boolean, rescan?:boolean, checkOnly?:boolean, prepared?:Prepared} = {}) {
  function fail(code:string,file="") {
    stop();
    if (rescan) {
      state();
      write("joinNote",[t("Check failed.","检查失败。"),file,explain(code)].filter(Boolean).join(" "));
      return;
    }
    failure = {code,file};
    state();
    if (local) {
      el("notice").focus({preventScroll:true});
      el("notice").scrollIntoView({block:"center"});
    }
  }
  if (!checkOnly && !confirmed && unsaved()) {
    const warning = dialog("discard");
    video("ref").pause();
    button("replace").onclick = () => {
      warning.close();
      recover(files,sample,session,{confirmed:true});
    };
    warning.onclose = () => { button("replace").onclick = null; };
    warning.showModal();
    return;
  }
  stop();
  dialog("input").close();
  video("ref").pause();
  failure = null;
  const portrait = !session && (sample ? wideExercise() : input("portrait").checked);
  const bar = el<HTMLProgressElement>("progress");
  bar.value = 0;
  write("phase", sample ? t("Recovering the sample edit…","正在重建示例时间线…") : t("Reading footage…","正在读取素材…"));
  try {
    workerUrl = prepared?.url ?? URL.createObjectURL(new Blob([WORKER_SOURCE], {type:"text/javascript"}));
    const worker = task = prepared?.worker ?? new Worker(workerUrl);
    const read = () => worker.postMessage(session ? {files,edit:session.edit,rescan} : portrait ? {files,portrait} : files);
    worker.onerror = () => { if (task === worker) fail("BROWSER"); };
    worker.onmessage = ({data}) => {
      if (task !== worker) return;
      switch (data.type) {
        case "inspecting":
          bar.value = (data.index+1)/files.length;
          write("phase", [t("Checking files","正在检查素材"),(data.index+1)+" / "+files.length,files[data.index].name].join(" · "));
          break;
        case "inspected":
          inspecting = false;
          files.forEach((f,i) => checked.set(f,data.results[i]));
          if (checkOnly || checkFootage(data.results,portrait).warning ||
              (!portrait && portraitInSet(data.results)===0)) {
            stop();
            state();
            if (loaded) openFiles();
            focusReport();
          } else {
            bar.value = 0;
            read();
          }
          break;
        case "decode":
          const current = data.step ?? data.index, count = data.total ?? files.length;
          bar.value = .85 * (current + data.p) / count;
          const label = data.pass===0 ? t("Locating crops","正在查找取景区域") :
            data.pass===1 ? t("Reading motion","正在分析运动") : "";
          write("phase", [label,(current+1)+" / "+count,files[data.index].name].filter(Boolean).join(" · "));
          break;
        case "match":
          bar.value = .85 + .12 * data.p;
          write("phase", t("Matching frames…", "正在匹配镜头…"));
          break;
        case "checking":
          bar.value = .97;
          write("phase",portrait ? t("Checking framing and timing…","正在核对取景位置和剪点…") :
            t("Checking continuous shots…","正在检查连续片段…"));
          break;
        case "joins":
          stop();
          state();
          if (rescan && session?.edit === joinInput()) receiveJoins(data.joins);
          break;
        case "done":
          stop();
          const launch = findGeese && sample && !session && !loaded && !files.some(f=>f.name==="geese.mp4");
          const edit:Project["edit"] = data.edit;
          const track = sample && !session && edit.portrait && edit.reference.name==="tracking.mp4";
          const pan = panDemo && sample && !session && !loaded &&
            edit.segments.find(s=>s.match?.cropX!==undefined && edit.sources.some(c=>
              c.id===s.match!.sourceId && c.name==="geese.mp4"));
          const extension = sample && wideExercise() && !loaded && !session && !track && !launch && !pan
            ? demoExtension(edit,new URLSearchParams(location.search)) : undefined;
          const frame = session?.frame ?? extension?.frame ??
            (pan ? pan.start : launch ? edit.segments.find(needsReview)?.start : 0) ?? 0;
          const project = {files, sample, edit, joins:data.joins, stills:data.stills, mix:data.mix,
            frame, trims:session?.trims ?? extension?.trims};
          load(project);
          if (sample) { reference = undefined; sources = []; }
          else if (session) { reference = files[0]; sources = files.slice(1); }
          input("root").value = "";
          state();
          if (extension) void trim(project,edit,frame);
          else if (pan) button("reframeOpen").click();
          else if ((launch || track) && edit.segments.some(needsReview)) button(track?"findMotion":"addTakes").click();
          break;
        case "error": fail(data.message, data.file); break;
      }
    };
    // Check new personal footage before spending time decoding pictures.
    // A second attempt on a flagged selection still runs every decoder check.
    inspecting = local && !session && !sample && !files.every(f=>checked.has(f));
    if (prepared) worker.postMessage({chosen:prepared.chosen});
    else if (inspecting) worker.postMessage({inspect:files});
    else read();
    state();
  } catch { fail("BROWSER"); }
}
button("cancel").onclick = () => {
  const restore = inspecting && loaded;
  stop();
  state();
  if (restore || (!local && !currentEdit())) openFiles();
};
button("keep").onclick = () => dialog("discard").close();
function fileProblem(files: File[], count:number) {
  if (count > MAX_SOURCES) return explain("COUNT");
  const names = new Set<string>();
  for (const f of files) {
    if (!validName(f.name)) return explain("NAME");
    if (!f.size) return t("Empty file · ","文件为空 · ") + f.name;
    const key = nameKey(f.name);
    if (names.has(key)) return f.name + " — " + explain("DUPLICATE");
    names.add(key);
  }
  return "";
}
function fileLabels() {
  write("refLabel", reference?.name ?? t("Drop one file or click to browse","拖入一个文件或点击选择"));
  write("srcLabel", sources.length ? t("Add more files · "+sources.length+" selected","继续添加 · 已选 "+sources.length+" 个") :
    t("Drop files or click to browse","拖入多个文件或点击选择"));
  const list = el("fileList");
  list.replaceChildren();
  sources.forEach((f,i) => {
    const b = document.createElement("button");
    b.className = "flat";
    b.textContent = f.name + "  ×";
    b.title = t("Remove ","移除 ") + f.name;
    b.onclick = () => { previousTakes = undefined; sources.splice(i,1); selectionChanged(); };
    list.append(b);
  });
  const problem = local ? fileProblem(reference ? [reference,...sources] : sources,sources.length) : "";
  show("fileWarning", !!problem);
  write("fileWarning", problem);
  button("start").disabled = !!problem || !reference || !sources.length;
  write("singleOpen",reference ? t("Detect cuts in the finished video alone","只检测所选成片的剪点") :
    t("Only have the finished video? Detect cuts","只有一条成片？检测剪点"));
  if (local) {
    const files = reference ? [reference,...sources] : [];
    const ready = !button("start").disabled;
    const report = ready && files.every(f => checked.has(f));
    show("fileReport",report);
    show("fileList",!report);
    show("inspect",ready && !report);
    show("restoreTakes",!!previousTakes);
    const info = report ? files.map(f=>checked.get(f)!) : [];
    const portrait = input("portrait").checked;
    checkWarning = report && showFootage(files,info,portrait,
      i=>changeTakes(sources.filter((_,n)=>n!==i)), changeTakes);
    const offer = report && !checkWarning && !portrait && portraitInSet(info)===0;
    show("wideOffer",offer);
    button("start").classList.toggle("accent",!checkWarning && !offer);
    write("start",offer ? t("Use ordinary matching","普通匹配") : checkWarning ? t("Try recovery anyway","仍然尝试重建") : t("Recover timeline","重建时间线"));
    write("fileLimit", loaded ? t("A new timeline will replace the current project.", "新时间线会替换当前项目。") : t("Up to 128 takes and 120,000 frames in total. Give each file a different name.",
      "最多 128 份原片，所有视频合计不超过 12 万帧。文件名须各不相同。"));
  }
}
function clearCheck() {
  checked.clear();
  previousTakes = undefined;
  checkWarning = false;
  el("fileDetails").replaceChildren();
  button("exclude").onclick = null;
}
function focusReport() {
  if (el("fileReport").hidden) {
    if (previousTakes) button("restoreTakes").focus();
    return;
  }
  el("checkTitle").focus({preventScroll:true});
  el("fileReport").scrollIntoView({block:"start"});
}
function changeTakes(keep: File[]) {
  // A check truncated by the combined frame budget needs a fresh pass
  // after a removal. Do not reuse its "not checked" result.
  if (sources.some(f => checked.get(f)?.issue === "LIMIT")) clearCheck();
  previousTakes = sources;
  sources = keep;
  selectionChanged();
  focusReport();
}
button("restoreTakes").onclick = () => {
  if (!previousTakes) return;
  sources = previousTakes;
  previousTakes = undefined;
  selectionChanged();
  focusReport();
};
function selectionChanged() {
  if (local && !loaded) { failure = null; state(); }
  else fileLabels();
}
input("portrait").onchange = selectionChanged;
button("wideStart").onclick = ()=>{
  input("portrait").checked = true;
  fileLabels();
  recover([reference!,...sources],false);
};
function openSet(files:File[],download?:()=>void) {
  if (!local || loaded || task || dialog("chooseEdit").open) return;
  if (files.length===1) { findCuts(files[0]); return; }
  const issue = files.length<2 ? explain("COUNT") : fileProblem(files,files.length-1);
  if (issue) {
    write("fileWarning",issue);
    show("fileWarning",true);
    return;
  }
  fileLabels();
  chooseEdit(files,choice=>{
    clearCheck();
    [reference,...sources] = choice.files;
    input("portrait").checked = choice.portrait;
    choice.info?.forEach((info,i)=>checked.set(choice.files[i],info));
    selectionChanged();
    if (checkWarning) focusReport();
    else recover(choice.files,false,undefined,{prepared:choice.prepared});
  },download);
}

// The standalone Find exercise contains the same four public clips offered
// in the ZIP. Personal files never enter this download or the example data.
function findExample() {
  if (!FIND_SET) return;
  const files = FIND_SET.map(({name,data})=>new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],name,{type:"video/mp4"}));
  openSet(files,async ()=>{
    const zip = await Promise.all(files.map(async f=>[f.name,new Uint8Array(await f.arrayBuffer())] as const));
    save("SpliceBack-four-files.zip",new Uint8Array(zipSync({...Object.fromEntries(zip),
      "LICENSE.txt":strToU8(MEDIA_LICENSE)},{level:0,mtime:new Date(2026,0,1)})),"application/zip");
  });
}
function singleExample() {
  if (!SINGLE_CLIP) return;
  const {name,data}=SINGLE_CLIP;
  findCuts(new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],name,{type:"video/mp4"}),true);
}
button("singleOpen").onclick = () => {
  if (reference) findCuts(reference);
  else input("singleFile").click();
};
input("singleFile").onchange = () => {
  const picker=input("singleFile"), file=picker.files?.[0];
  picker.value="";
  if (file) findCuts(file);
};
button("singleAgain").onclick = singleExample;
button("trySet").onclick = findExample;
input("setFiles").onchange = ()=>{
  const picker = input("setFiles");
  const files = Array.from(picker.files ?? []);
  picker.value = "";
  if (files.length) openSet(files);
};
const setDrop = el("setDrop");
setDrop.ondragover = e=>{ e.preventDefault(); setDrop.classList.add("over"); };
setDrop.ondragleave = ()=>setDrop.classList.remove("over");
setDrop.ondrop = e=>{
  e.preventDefault();
  setDrop.classList.remove("over");
  if (e.dataTransfer?.files.length) openSet(Array.from(e.dataTransfer.files));
};
function openFiles() {
  video("ref").pause();
  fileLabels();
  dialog("input").showModal();
}
for (const [id,field] of [["refDrop","refFile"],["srcDrop","srcFiles"]]) {
  const drop = el(id), picker = input(field);
  function add(files: FileList | null) {
    if (!files?.length) return;
    clearCheck();
    if (field === "refFile") reference = files[0];
    else sources.push(...Array.from(files));
    picker.value = "";
    selectionChanged();
  }
  picker.onchange = () => add(picker.files);
  drop.ondragover = e => { e.preventDefault(); drop.classList.add("over"); };
  drop.ondragleave = () => drop.classList.remove("over");
  drop.ondrop = e => {
    e.preventDefault();
    drop.classList.remove("over");
    const files = e.dataTransfer?.files;
    if (local && !loaded && files && files.length>1 && field==="refFile") {
      openSet(Array.from(files));
    } else add(files ?? null);
  };
}
for (const event of ["dragover","drop"]) window.addEventListener(event, e=>e.preventDefault());
button("open").onclick = openFiles;
button("retry").onclick = () => { openFiles(); if (local) focusReport(); };
button("inspect").onclick = () => recover([reference!,...sources],false,undefined,{checkOnly:true});
button("start").onclick = () => recover([reference!,...sources],false);
button("loadDemo").onclick = button("example").onclick = () => recover(sampleMedia(),true);
button("zip").onclick = () => sampleZip();
button("media").onclick = () => sampleZip(format.value === "portrait-mlt");
button("movingDemo").onclick = () => {
  if (!loaded?.sample || !wideExercise() || task) return;
  recover(sampleMedia(undefined,false,currentEdit().reference.name!=="tracking.mp4"),true);
};
button("omitTake").onclick = () => {
  if (!loaded?.sample || !wideExercise() || task) return;
  recover(sampleMedia(undefined,loaded.files.some(f=>f.name==="geese.mp4")),true);
};
button("addTakes").onclick = () => {
  if (!loaded || task) return;
  video("ref").pause();
  showAddTakes(loaded);
};
button("findMotion").onclick = () => {
  if (!loaded || task) return;
  video("ref").pause();
  showAddTakes(loaded,true);
};
button("reframeOpen").onclick = () => {
  if (!loaded || task) return;
  video("ref").pause();
  showReframe(currentEdit(),loaded.files,currentFrame(),
    loaded.sample ? draft=>sampleZip(true,draft) : undefined);
};
button("compareExport").onclick = () => {
  if (!loaded || task) return;
  video("ref").pause();
  showComparison(currentEdit(),loaded.files,currentFrame());
};
button("rough").onclick = () => {
  if (!loaded || task) return;
  video("ref").pause();
  showRoughCut(currentEdit(),loaded.files,loaded.sample,reviewAt);
};

const format = el<HTMLSelectElement>("format");
const originalSize = input("originalSize");
// Consent applies only to this export. Cuts and source choices can change
// between visits to the dialog, even within the same project.
dialog("output").onclose = () => {
  originalSize.checked = false;
  if (format.value === "portrait-mlt") format.value = "otio";
};
function updateSize() {
  const edit = currentEdit();
  const plan = edit && originalSizePlan(edit, format.value);
  write("sizeLabel",edit?.portrait ? t("Make a 16:9 project at original size","按原片尺寸创建 16:9 横屏工程") :
    t("Use original footage resolution for the project","按原素材分辨率建工程"));
  originalSize.disabled = !plan?.available;
  if (originalSize.disabled) originalSize.checked = false;
  show("sizeChoice", !!plan?.available);
  show("sizeNote", !!plan);
  if (!plan) {
    if (edit?.portrait && (format.value==="mlt" || format.value==="xml")) {
      show("sizeNote",true);
      write("sizeNote",t("Link every shot to wide takes of one size to export a landscape project.",
        "每段都关联到相同尺寸的横屏原片后，才可以导出横屏工程。"));
      return;
    }
    write("sizeNote", "");
    return;
  }
  if (!plan.available) {
    write("sizeNote", t("XML needs every shot matched to use the originals’ resolution. Use MLT for a partial match.",
      "XML 需全部镜头匹配后才能按原素材分辨率建工程。部分匹配时可选择 MLT。"));
    return;
  }
  const {width, height, fps} = edit.reference;
  const duration = (frames: number) => {
    const seconds = (frames / fps).toFixed(2);
    return t(`${frames} ${frames === 1 ? "frame" : "frames"} (${seconds} s)`, `${frames} 帧（${seconds} 秒）`);
  };
  const sizes = `${width}×${height} → ${plan.width}×${plan.height}`;
  write("sizeNote", t(sizes + " if selected", "勾选后 " + sizes) + "\n" +
    t("Originals ", "原素材 ") + duration(plan.matchedFrames) + t(" · Finished video ", " · 沿用成片 ") + duration(plan.referenceFrames) +
    (plan.referenceFrames ? t("\nUnresolved and kept shots still use the lower-resolution finished video.",
      "\n未匹配和已确认沿用成片的镜头仍使用低分辨率成片画面。") : ""));
}
function formatFields() {
  write("exportError","");
  show("rootField", format.value !== "csv");
  updateSize();
  const framed = format.value === "portrait-mlt";
  updateSound(framed ? "mlt" : format.value);
  const plan = framed && currentEdit() ? portraitMltPlan(currentEdit()) : null;
  button("save").disabled = button("media").disabled = framed && !plan;
  write("media",framed ? t("Project + media ZIP","工程和素材 ZIP") : t("Sample media ZIP","示例素材 ZIP"));
  if (!framed) return;
  show("sizeNote",true);
  if (!plan) {
    if (currentEdit().reference.width % 2) {
      write("sizeNote", t("Editable portrait framing needs an even portrait width to render correctly in Shotcut.",
        "成片宽度为奇数，Shotcut 渲染可能错位。可编辑的竖屏取景需要偶数宽度。"));
      return;
    }
    write("sizeNote",t("Link a shot with an estimated crop first. Use ordinary MLT for timing alone.",
      "请先关联至少一个带取景位置的镜头。只需要剪辑时间时，可选择普通 MLT。"));
    return;
  }
  const {fixed,moving,keyframes,referenceFrames} = plan;
  write("sizeNote", t(
    `9:16 · Moving shots ${moving} · Keyframes ${keyframes} · Fixed shots ${fixed}\nSelect the V1 track header → Filters → Size, Position & Rotate. If you move shots, realign the track keyframes.`,
    `9:16 · 移动镜头 ${moving} · 关键帧 ${keyframes} · 固定镜头 ${fixed}\n点 V1 轨道头 → 滤镜 → 大小、位置和旋转。挪动镜头后，请同步调整轨道关键帧。`) +
    (referenceFrames ? t(`\nNo crop available for ${referenceFrames} frames. They will use the finished video.`,
      `\n${referenceFrames} 帧缺少取景信息，将沿用竖屏成片。`) : ""));
}
format.onchange = formatFields;
button("export").onclick = () => {
  video("ref").pause();
  input("mix").checked = false;
  const {segments,reference} = currentEdit();
  const { pending, kept } = reviewCounts(segments);
  write("exportInfo", reference.name + " · " + t(segments.length + " shots · " + pending + " unresolved",
    segments.length + " 个镜头 · " + pending + " 段待确认") +
    (pending ? t(" (using the finished video)", "（暂用成片）") : "") +
    (kept ? t(" · " + kept + " kept from the finished video", " · 已确认沿用成片 " + kept + " 段") : ""));
  show("portraitFormat",!!currentEdit().portrait);
  show("media", sampleOpen());
  formatFields();
  dialog("output").showModal();
};
button("save").onclick = () => {
  const edit = currentEdit(), folder = input("root").value;
  const useOriginalSize = originalSize.checked && !originalSize.disabled;
  const name = edit.reference.name.replace(/\.[^.]*$/,"") + "-recovered." + format.value;
  try {
    if (format.value === "csv") save(name, toCsv(edit), "text/csv;charset=utf-8");
    if (format.value === "xml") save(name, toXmeml(edit,folder,useOriginalSize), "application/xml");
    if (format.value === "portrait-mlt") save(edit.reference.name.replace(/\.[^.]*$/,"") + "-portrait.mlt",
      toPortraitMlt(edit,folder,mixForExport()), "application/xml");
    if (format.value === "mlt") save(name, toMlt(edit,folder,mixForExport(),useOriginalSize), "application/xml");
    if (format.value === "otio") save(name, toOtio(edit,folder,mixForExport()), "application/json");
    dialog("output").close();
  } catch (error) {
    if ((error as Error).message === "ORIGINAL_SIZE") {
      updateSize();
      write("exportError", t("Original resolution is unavailable for this timeline and format.",
        "当前时间线和导出格式无法使用原素材分辨率。"));
      return;
    }
    if ((error as Error).message === "NAME") {
      write("exportError", t("Remove colons from the media filenames before exporting to MLT.",
        "MLT 导出不支持带有冒号的素材文件名，请先重命名。"));
      return;
    }
    write("exportError", t("Check the folder path. Enter an absolute local path or leave it blank.",
      "请检查文件夹路径。使用本机绝对路径，或留空。"));
  }
};
button("about").onclick = () => { video("ref").pause(); dialog("help").showModal(); };
for (const close of document.querySelectorAll<HTMLButtonElement>(".close")) {
  if (close.id!=="sceneClose") close.onclick = () => close.closest("dialog")!.close();
}
button("lang").onclick = () => { translate(true); redraw(); state(); if (loaded) formatFields(); };
enableProjects(() => loaded!, (saved,sample) => recover(saved.files,sample,saved));

function load(project: Project) {
  clearCheck();
  activate(project,"review");
  loaded = project;
  input("portrait").checked = !!project.edit.portrait;
  setMix(project.mix);
  openEdit(project,files => {
    if (!loaded) return;
    loaded.files = files;
    if (!loaded.sample) {
      reference = files[0];
      sources = files.slice(1);
    }
  });
}

button("findJoins").onclick = () => {
  const edit = joinInput();
  if (!loaded || task || !edit) return;
  // The worker only returns suggestions. Current edits, undo and trims stay local.
  recover(loaded.files, loaded.sample, {edit,frame:currentFrame()}, {confirmed:true, rescan:true});
};

button("goCut").onclick = () => {
  if (!loaded || task) return;
  video("ref").pause();
  void trim(loaded,currentEdit(),currentFrame());
};

onReviewReady(() => !!loaded && changed(), () => {
  clearCheck();
  loaded = undefined;
  reference = undefined;
  sources = [];
  releaseMedia();
}, () => { if (loaded) markSaved(); });

input("portrait").checked = wideExercise() || (local && new URLSearchParams(location.search).get("portrait")==="1");

export function startReview() {
  translate();
  if (local) {
    show("loadDemo", false);
    if (location.protocol === "https:" || location.protocol === "http:") {
      // Download the original static file, never the live document with user data.
      el<HTMLAnchorElement>("offline").href = location.origin + location.pathname;
      show("offline", true);
    }
    state();
    if (FIND_SET) findExample();
    if (SINGLE_CLIP) singleExample();
    return;
  }
  recover(sampleMedia(undefined,findGeese,movingDemo),true);
}

export function enterReview(project: Project) {
  translate();
  failure = null;
  if (loaded === project) {
    redraw();
    jump(project.frame);
  } else {
    reference = project.sample ? undefined : project.files[0];
    sources = project.sample ? [] : project.files.slice(1);
    input("root").value = "";
    load(project);
  }
  state();
  formatFields();
  video("ref").focus({preventScroll:true});
}
