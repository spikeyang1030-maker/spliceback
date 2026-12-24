import { checkFootage, type FileInfo } from "./core/footage.ts";
import { button, el, explain, show, t, write } from "./view.ts";

function describe(info: FileInfo) {
  const dimensions = info.width && info.height ? info.width+" × "+info.height : "";
  const options = info.rates.map(rate => Number(rate.toFixed(3))).join(t(" or "," 或 "));
  return [dimensions, options && options+" fps"].filter(Boolean).join(" · ");
}

function reason(issue: string) {
  switch (issue) {
    case "MIXED": return t("Frame rate differs from the finished video.", "与成片帧率不同。");
    case "PORTRAIT": return t("Choose a 9:16 export or turn off landscape recovery.",
      "请选择 9:16 成片，或取消下方的横屏恢复选项。");
    case "NO_VIDEO": return t("No video track found.", "没有找到视频轨道。");
    case "UNREADABLE": return t("Cannot read video metadata. Check the file or try H.264 MP4.",
      "无法读取视频信息。请检查文件，或试用 H.264 MP4。");
    case "LIMIT": return t("Not checked in full. Reduce the selection and check again.",
      "未能完整检查。请减少素材后重新检查。");
    default: return issue ? explain(issue) : "";
  }
}

function row(file: File, info: FileInfo, issue: string, index: number, remove: (index:number)=>void) {
  const line = document.createElement("li");
  if (issue) line.className = "flagged";
  const title = document.createElement("strong");
  title.textContent = (index ? "" : t("Finished · ","成片 · ")) + file.name;
  title.dir = "auto";
  const spec = document.createElement("span");
  spec.textContent = describe(info);
  line.append(title, spec);
  if (issue) {
    const note = document.createElement("small");
    note.textContent = reason(issue);
    line.append(note);
  }
  if (index) {
    const b = document.createElement("button");
    b.className = "flat";
    b.setAttribute("aria-label", t("Remove ","移除 ")+file.name);
    b.textContent = t("Remove","移除");
    b.onclick = () => remove(index-1);
    line.append(b);
  }
  return line;
}

export function showFootage(files: File[], info: FileInfo[], portrait: boolean,
                            remove: (i:number)=>void, exclude: (keep:File[])=>void) {
  const {issues,flagged,conflict,limit,canExclude,warning} = checkFootage(info,portrait);
  const count = flagged.length;
  const title = limit ? explain("LIMIT") :
    conflict ? t("No single frame rate fits this set.", "这组视频找不到共同帧率。") :
    warning ? t("Check "+count+" of "+files.length+" files", files.length+" 份文件中有 "+count+" 份需要检查") :
    t("Timing and size check passed", "帧率和尺寸初检通过");
  write("checkTitle",title);
  el("checkTitle").classList.toggle("warn",warning);
  write("checkHint",conflict ? t("Some short clips fit several rates. Choose files with one shared rate.",
    "短片可能符合多种帧率。请保留有共同帧率的文件。") :
    t("Based on video metadata. Recovery checks the decoded frames too.",
      "初检使用文件信息，重建时还会核对解码后的画面。"));
  const list = el("fileDetails");
  const order = files.map((_,i)=>i).slice(1).sort((a,b)=>Number(!!issues[b])-Number(!!issues[a]));
  list.replaceChildren(...[0,...order].map(i=>row(files[i],info[i],issues[i],i,remove)));
  list.scrollTop = 0;
  show("exclude",canExclude);
  button("exclude").onclick = canExclude ? () => exclude(files.slice(1).filter((_,i)=>!issues[i+1])) : null;
  write("exclude",t("Remove "+count+" flagged "+(count===1?"take":"takes"),"从列表移除 "+count+" 份问题原片"));
  return warning;
}
