import { zipSync, strToU8 } from "fflate";
import type { Edit } from "./core/types.ts";
import { reviewCounts } from "./core/review.ts";
import { enableProjects } from "./projects.ts";
import { mixForExport, setMix, updateSound } from "./sound.ts";
import { originalSizePlan, toCsv, toMlt, toOtio, toXmeml } from "./core/export.ts";
import { changed, currentEdit, openEdit, redraw, sampleOpen } from "./editor.ts";
import { button, dialog, el, explain, input, save, show, t, translate, video, write } from "./view.ts";

declare const WORKER_SOURCE: string;
declare const DEMO: {name: string, data: string}[];
declare const SILENT: {size: number, prefix: string, offset: number};

let reference: File | undefined;
let sources: File[] = [];
let activeFiles: File[] = [];
let task: Worker | null = null;
let workerUrl = "";
let failure: { code: string, file: string } | null = null;

function sampleMedia(savedSize?: number) {
  return DEMO.map(({name,data}) => {
    const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
    if (name === "reference.mp4" && savedSize === SILENT.size) {
      const header = Uint8Array.from(atob(SILENT.prefix), c => c.charCodeAt(0));
      const video = bytes.subarray(SILENT.offset, SILENT.offset + SILENT.size - header.length);
      return new File([header,video], name, {type:"video/mp4"});
    }
    return new File([bytes], name, { type: "video/mp4" });
  });
}
async function sampleZip() {
  const media = await Promise.all(sampleMedia(activeFiles[0]?.size).map(async f => [f.name, new Uint8Array(await f.arrayBuffer())] as const));
  const license = el("help").querySelector("pre")!.textContent!.split("\n\nfflate ")[0];
  const zip = zipSync({...Object.fromEntries(media), "LICENSE.txt": strToU8(license)}, {level: 0});
  save("SpliceBack-demo.zip", new Uint8Array(zip), "application/zip");
}

function stop() {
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
  button("export").disabled = !ready;
  button("open").disabled = busy;
  button("lang").disabled = busy;
  if (failure) {
    const active = currentEdit()?.reference.name;
    write("error", [failure.file, explain(failure.code),
      active && t("Still open · " + active, "保留原项目 · " + active)].filter(Boolean).join("  "));
  }
  document.body.dataset.state = failure ? "error" : busy ? "loading" : ready ? "ready" : "empty";
}
function fail(code: string, file = "") {
  stop();
  failure = {code,file};
  state();
}
function recover(files: File[], sample: boolean, session?: {edit: Edit, frame:number}, confirmed = false) {
  if (!confirmed && changed()) {
    const warning = dialog("discard");
    video("ref").pause();
    button("replace").onclick = () => {
      warning.close();
      recover(files,sample,session,true);
    };
    warning.onclose = () => { button("replace").onclick = null; };
    warning.showModal();
    return;
  }
  stop();
  dialog("input").close();
  video("ref").pause();
  failure = null;
  const bar = el<HTMLProgressElement>("progress");
  bar.value = 0;
  write("phase", sample ? t("Recovering the sample edit…","正在重建示例时间线…") : t("Reading footage…","正在读取素材…"));
  try {
    workerUrl = URL.createObjectURL(new Blob([WORKER_SOURCE], {type:"text/javascript"}));
    const worker = task = new Worker(workerUrl);
    worker.onerror = () => { if (task === worker) fail("BROWSER"); };
    worker.onmessage = ({data}) => {
      if (task !== worker) return;
      switch (data.type) {
        case "decode":
          bar.value = .85 * (data.index + data.p) / files.length;
          write("phase", (data.index+1)+" / "+files.length+" · "+files[data.index].name);
          break;
        case "match":
          bar.value = .85 + .15 * data.p;
          write("phase", t("Matching frames…", "正在匹配镜头…"));
          break;
        case "done":
          stop();
          activeFiles = files;
          setMix(data.mix);
          openEdit(data.edit, files, sample, data.stills, session?.frame ?? 0);
          if (sample) { reference = undefined; sources = []; }
          else if (session) { reference = files[0]; sources = files.slice(1); }
          input("root").value = "";
          state();
          break;
        case "error": fail(data.message, data.file); break;
      }
    };
    worker.postMessage(session ? {files,edit:session.edit} : files);
    state();
  } catch { fail("BROWSER"); }
}
button("cancel").onclick = () => { stop(); state(); if (!currentEdit()) openFiles(); };
button("keep").onclick = () => dialog("discard").close();
window.addEventListener("beforeunload", event => {
  if (changed()) { event.preventDefault(); event.returnValue = true; }
});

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
    b.onclick = () => { sources.splice(i,1); fileLabels(); };
    list.append(b);
  });
  button("start").disabled = !reference || !sources.length;
}
function openFiles() {
  video("ref").pause();
  fileLabels();
  dialog("input").showModal();
}
for (const [id,field] of [["refDrop","refFile"],["srcDrop","srcFiles"]]) {
  const drop = el(id), picker = input(field);
  function add(files: FileList | null) {
    if (!files?.length) return;
    if (field === "refFile") reference = files[0];
    else sources.push(...Array.from(files));
    picker.value = "";
    fileLabels();
  }
  picker.onchange = () => add(picker.files);
  drop.ondragover = e => { e.preventDefault(); drop.classList.add("over"); };
  drop.ondragleave = () => drop.classList.remove("over");
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove("over"); add(e.dataTransfer?.files ?? null); };
}
for (const event of ["dragover","drop"]) window.addEventListener(event, e=>e.preventDefault());
button("open").onclick = button("retry").onclick = openFiles;
button("start").onclick = () => recover([reference!,...sources],false);
button("loadDemo").onclick = button("example").onclick = () => recover(sampleMedia(),true);
button("zip").onclick = button("media").onclick = sampleZip;

const format = el<HTMLSelectElement>("format");
const originalSize = input("originalSize");
// Consent applies only to this export. Cuts and source choices can change
// between visits to the dialog, even within the same project.
dialog("output").onclose = () => { originalSize.checked = false; };
function updateSize() {
  const edit = currentEdit();
  const plan = edit && originalSizePlan(edit, format.value);
  originalSize.disabled = !plan?.available;
  if (originalSize.disabled) originalSize.checked = false;
  show("sizeChoice", !!plan?.available);
  show("sizeNote", !!plan);
  if (!plan) {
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
  updateSound(format.value);
}
format.onchange = formatFields;
button("export").onclick = () => {
  video("ref").pause();
  const {segments,reference} = currentEdit();
  const { pending, kept } = reviewCounts(segments);
  write("exportInfo", reference.name + " · " + t(segments.length + " shots · " + pending + " unresolved",
    segments.length + " 个镜头 · " + pending + " 段待确认") +
    (pending ? t(" (using the finished video)", "（暂用成片）") : "") +
    (kept ? t(" · " + kept + " kept from the finished video", " · 已确认沿用成片 " + kept + " 段") : ""));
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
  close.onclick = () => close.closest("dialog")!.close();
}
button("lang").onclick = () => { translate(true); redraw(); state(); formatFields(); };
enableProjects(() => activeFiles, sampleMedia, (saved,sample) => recover(saved.files,sample,saved));
translate();
recover(sampleMedia(),true);
