import { checkFootage, type FileInfo } from "./core/footage.ts";
import type { EditHint } from "./core/find-edit.ts";
import { button, dialog, el, explain, input, show, t, video, write } from "./view.ts";

declare const WORKER_SOURCE: string;

export interface Prepared {
  worker: Worker;
  url: string;
  chosen: number;
}

interface Choice {
  files: File[];
  portrait: boolean;
  info?: FileInfo[];
  prepared?: Prepared;
}

// Keep the existing file selection intact until the user confirms a role.
// The one video preview and all comparison data die with the dialog, except
// when the recovery worker can reuse the exact selected set.
export function chooseEdit(files: File[], accept: (choice:Choice)=>void, download?:()=>void) {
  const panel = dialog("chooseEdit");
  if (panel.open) return;
  const list = el("setList"), preview = video("setPreview"), use = button("useSet");
  const bar = el<HTMLProgressElement>("setProgress");
  const wide = input("setPortrait"), cues = el("setCues");
  let current = -1, vertical = -1, prepared = false, pending = true, check = false;
  let worker: Worker | undefined, url = "", media = "";
  let info: FileInfo[] | undefined, hint: EditHint | undefined;
  const radios: HTMLInputElement[] = [], specs: HTMLElement[] = [];
  const tip = (message:string)=>write("setTip",message);

  function releaseWorker() {
    worker?.terminate();
    worker = undefined;
    if (url) URL.revokeObjectURL(url);
    url = "";
  }
  function clearVideo() {
    preview.onloadedmetadata = null;
    preview.pause();
    preview.removeAttribute("src");
    preview.load();
    if (media) URL.revokeObjectURL(media);
    media = "";
  }
  function cleanup() {
    releaseWorker();
    preview.onerror = null;
    clearVideo();
    list.replaceChildren();
    cues.replaceChildren();
    use.onclick = button("leaveSet").onclick = button("getSet").onclick = panel.oncancel = null;
    write("setName","");
    write("setEvidence","");
    tip("");
  }
  function close() {
    panel.close();
    cleanup();
  }
  function refresh() {
    const selected = current>=0;
    const landscape = selected && current===vertical;
    show("setOption",landscape);
    use.disabled = !selected || pending;
    write("useSet",check ? t("Check files","检查素材") : t("Recover timeline","重建时间线"));
    cues.replaceChildren();
    if (hint && current===hint.index) {
      const {fps} = hint;
      for (const {source,at} of hint.support) {
        const cue = document.createElement("button");
        const time = document.createElement("span");
        const seconds = Math.floor(at/fps);
        time.textContent = Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0");
        const file = document.createElement("b");
        file.dir = "auto";
        file.textContent = files[source].name;
        cue.setAttribute("aria-label",files[source].name+" · "+time.textContent);
        cue.append(time,file);
        cue.title = t("Preview edit frame ","预览成片帧 ")+at+" · "+files[source].name;
        cue.onclick = ()=>{
          preview.pause();
          // This jump is just a preview. The verified frame map comes
          // from the full matcher after the user confirms the edit.
          const seek = ()=>{ preview.currentTime = (at+.35)/fps; };
          if (preview.readyState>=1) seek();
          else preview.onloadedmetadata = seek;
        };
        cues.append(cue);
      }
    }
    write("setEvidence",landscape ? t("Only 9:16 video among 16:9 takes. Check the framing.",
      "这组 16:9 原片中唯一的 9:16 视频。请确认取景方式。") :
      hint?.index===current ? t("Sequences from "+hint.support.length+" other files. Jump to a match in the edit.",
        "画面与另外 "+hint.support.length+" 份视频相符。点文件名看成片里的对应片段。") : "");
  }
  function select(index:number) {
    current = index;
    radios[index].checked = true;

    wide.checked = current===vertical;
    clearVideo();
    write("setName",files[index].name);
    show("setEmpty",false);
    show("setPreview",true);
    preview.muted = true;
    preview.src = media = URL.createObjectURL(files[index]);
    refresh();
    const item = radios[index].closest("label")!;
    const row = item.getBoundingClientRect(), area = list.getBoundingClientRect();
    if (row.top<area.top || row.bottom>area.bottom) list.scrollTop += row.top-area.top;
  }

  clearVideo();
  show("setPreview",false);
  show("setEmpty",true);
  write("setEmpty",t("Select a video to preview it","选中一个视频即可预览"));
  preview.onerror = ()=>{
    if (!preview.error || !panel.open) return;
    show("setPreview",false);
    show("setEmpty",true);
    write("setEmpty",t("Preview unavailable. Check the file format.","无法预览，请检查视频格式。"));
  };
  wide.checked = false;
  list.replaceChildren(...files.map((file,i)=>{
    const row = document.createElement("label");
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "finishedVideo";
    radio.onchange = ()=>select(i);
    const body = document.createElement("span");
    const name = document.createElement("b");
    name.dir = "auto";
    name.textContent = file.name;
    const spec = document.createElement("small");
    radios.push(radio);
    specs.push(spec);
    body.append(name,spec);
    row.append(radio,body);
    return row;
  }));
  refresh();
  bar.value = 0;
  show("setProgress",true);
  tip(t("Reading file details…","正在读取文件信息…"));
  button("leaveSet").onclick = close;
  show("setAction",!download);
  show("getSet",!!download);
  button("getSet").onclick = download ?? null;
  write("chooseTitle",download ? t("Which of the four is the edit?","四段中哪份是成片？") :
    t("Which video is the edit?","哪一份是成片？"));
  panel.oncancel = e=>{ e.preventDefault(); close(); };
  use.onclick = ()=>{
    if (current<0 || pending) return;
    const order = [current,...files.map((_,i)=>i).filter(i=>i!==current)];
    const portrait = current===vertical && wide.checked;
    const reuse = prepared && worker && !portrait ? {worker,url,chosen:current} : undefined;
    if (reuse) { worker = undefined; url = ""; }
    const choice = {files:order.map(i=>files[i]),portrait,info:info && order.map(i=>info![i]),prepared:reuse};
    close();
    accept(choice);
  };
  panel.showModal();
  function manual(message:string) {
    releaseWorker();
    pending = false;
    show("setProgress",false);
    tip(message);
    refresh();
  }
  try {
    url = URL.createObjectURL(new Blob([WORKER_SOURCE],{type:"text/javascript"}));
    const active = worker = new Worker(url);
    active.onerror = ()=>{ if (active===worker) manual(explain("BROWSER")); };
    active.onmessage = ({data})=>{
      if (active!==worker) return;
      if (data.type==="inspecting") {
        bar.value = .1*(data.index+1)/files.length;
      } else if (data.type==="setInfo") {
        const details: FileInfo[] = data.info;
        info = details;
        pending = false;
        vertical = data.vertical;
        details.forEach((f,i)=>{
          const rate = f.rates.length===1 ? " · "+Number(f.rates[0].toFixed(3))+" fps" : "";
          specs[i].textContent = f.issue ? t("Check this file","需要检查") :
            f.width+"×"+f.height+" · "+f.count+t(" frames"," 帧")+rate;
        });
        if (current<0 && vertical>=0) select(vertical);
        wide.checked = vertical>=0 && current===vertical;
        check = checkFootage(details,false).warning;
        if (check) {
          manual(t("Check file compatibility. Select the edit to see the report.","文件可能不兼容，请选择成片后查看检查结果。"));
        } else if (!data.scan) {
          manual(vertical>=0 ? t("Suggested by dimensions only. Confirm the finished video.",
            "仅按画面尺寸推荐，请确认哪一份是成片。") : t("Select the finished video to continue.","请选择成片以继续。"));
        } else {
          tip(t("Comparing footage locally. You can pick the edit at any time.",
            "正在本机比对画面，也可以直接选择成片。"));
          refresh();
        }
      } else if (data.type==="decode") {
        bar.value = .1+.7*(data.index+data.p)/files.length;
      } else if (data.type==="comparing") {
        bar.value = .8+.2*data.p;
      } else if (data.type==="discovered") {
        hint = data.hint;
        prepared = true;
        show("setProgress",false);
        if (hint && current<0) select(hint.index);
        tip(hint ? t("Suggested edit · ","建议的成片 · ")+files[hint.index].name :
          t("No single edit stands out. Choose the finished video.","没有发现明确的成片，请手动选择。"));
        refresh();
      } else if (data.type==="error") {
        manual([data.file,explain(data.message)].filter(Boolean).join(" · "));
      }
    };
    active.postMessage({discover:true,files});
  } catch { manual(explain("BROWSER")); }
}
