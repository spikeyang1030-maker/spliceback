import { canRefine } from "./core/motion-review.ts";
import { motionIssue } from "./core/motion-search.ts";
import { roughCutPlan } from "./core/rough-cut.ts";
import { mp4Limit } from "./core/recut.ts";
import { cropWidth } from "./core/portrait-geometry.ts";
import { hasSample, wideExercise, clockExercise } from "./sample.ts";
import { hasTrims, trimsChanged, type Project } from "./workspace.ts";
import type { Candidate, Clip, Edit, Segment, Still } from "./core/types.ts";
import { assign, needsReview, reviewCounts, splitAt } from "./core/review.ts";
import { joinGroups, joinShots, type Join } from "./core/join.ts";
import { clock } from "./core/timing.ts";
import { difference } from "./difference.ts";
import { button, dialog, el, explain, input, range, show, t, video, write } from "./view.ts";

const ref = video("ref"), take = video("source");
const palette = ["#ffb27d", "#7bd9d4", "#b3adff", "#ef91b6", "#ecda79", "#99d992"];
let edit: Edit;
let checkpoint: Edit;
let urls = new Map<string, string>();
let syncFiles: (files:File[]) => void;
let media: File[] = [];
let index = 0, frame = 0, inspect: number | null = null;
let isSample = false;
let history: Edit[] = [];
let animation = 0;
let previews: Still[] = [];

export function currentEdit() { return edit; }
export function changed() { return !!edit && edit !== checkpoint; }
export function markSaved() { checkpoint = edit; show("changed",false); }
export function currentFrame() { return frame; }
export function sampleOpen() { return isSample; }

function source(id: string): Clip {
  return edit.sources.find(c => c.id === id)!;
}
function color(c: Candidate | null): string {
  return c ? palette[edit.sources.indexOf(source(c.sourceId)) % palette.length] : "#a5a9ae";
}
function time(n: number) { return clock(n, edit.reference.fps); }
function altText(shot: Segment) {
  if (shot.status === "kept") return t("Kept export", "已沿用成片");
  return shot.status === "missing" ? t("Missing", "缺失") : t("Review", "待确认");
}
function seek(v: HTMLVideoElement, id: string, pos: number) {
  const url = urls.get(id)!;
  if (v.src !== url) v.src = url;
  // Aim just inside the frame to avoid rounding to the previous timestamp.
  v.currentTime = (pos + 0.35) / edit.reference.fps;
}
// A cue for comparing the two monitors. It never crops a rendered frame.
let drawCrop = true;
function cropAt(selection:Candidate|null|undefined, offset:number) {
  return selection?.cropPath?.[offset] ?? selection?.cropX;
}
function drawWindow(id:string, selection:Candidate|null, x:number|undefined) {
  const box=el(id);
  box.hidden=!edit.portrait || !selection || x===undefined || (id==="cropBox" && !drawCrop);
  if (box.hidden || !selection || x===undefined) return;
  const {width,height}=source(selection.sourceId);
  box.style.left=100*x/width+"%";
  box.style.width=100*cropWidth(height)/width+"%";
}

button("toggleCrop").onclick=()=>{
  drawCrop=!drawCrop;
  renderSource();
};

function renderSource() {
  const shot = edit.segments[index];
  const kept = shot.status === "kept";
  const selection = kept ? null : shot.match ?? shot.alternatives[0];
  // When browsing outside the take's linked interval there is no known path.
  const offset=inspect===null || !selection ? frame-shot.start : inspect-selection.sourceStart;
  const x=cropAt(selection,offset);
  drawWindow("cropBox",selection,x);
  if (edit.portrait) {
    show("toggleCrop",x!==undefined);
    button("toggleCrop").setAttribute("aria-pressed",String(drawCrop));
    write("toggleCrop",drawCrop?t("Hide crop","隐藏取景框"):t("Show crop","显示取景框"));
    write("wideNote",x===undefined ? t("No estimated crop for this shot.","这段没有取景区域估计。") :
      selection?.cropPath ? t("Moving crop · "+x+" px from the left","移动取景 · 距原片左侧 "+x+" 像素") :
      t("Portrait crop · "+x+" px from the left","竖屏取景 · 距原片左侧 "+x+" 像素"));
  }
  show("empty", !selection && !kept);
  show("source", !!selection || kept);
  button("handle").disabled = !selection || !selection.sourceStart;
  input("scan").disabled = !selection;
  button("resetShot").disabled = inspect === null;
  write("resetShot", kept ? t("Synced", "同步") : inspect === null ? t("Linked", "已联动") : t("Relink", "恢复联动"));
  take.parentElement!.parentElement!.style.setProperty("--tone", color(selection));
  if (kept) {
    seek(take, edit.reference.id, frame);
    range("scan", frame, edit.reference.frameCount - 1);
    write("sourceName", altText(shot) + " · " + edit.reference.name);
    write("sourceTime", time(frame));
    write("hint", t("This shot uses the finished video. Choose Review to link a source instead.",
      "已确认沿用成片。如需改用原素材，请点击「复核」。"));
    return;
  }
  if (!selection) {
    range("scan", 0, 0);
    write("sourceName", t("Unresolved", "未匹配"));
    write("sourceTime", "––:––:––:––");
    write("hint", t("Review this shot to set its source. It will use the finished video until then.",
      "请在镜头清单中为这段指定原素材，确认前会保留成片。"));
    return;
  }
  const src = source(selection.sourceId);
  const pos = inspect ?? (selection.sourceStart + frame - shot.start);
  seek(take, src.id, pos);
  write("sourceTime", time(pos));
  write("sourceName", (shot.match ? "" : t("Candidate · ", "候选 · ")) + src.name);
  range("scan", pos, src.frameCount - 1);
  const before = selection.sourceStart;
  const after = src.frameCount - (before + shot.end - shot.start);
  const diff = pos < before ? pos - before : Math.max(0, pos - (src.frameCount - after - 1));
  if (inspect !== null) {
    write("hint", diff < 0 ? t(-diff + " frames before this cut. Relink to return to the edit.",
      "比镜头入点早 " + (-diff) + " 帧。点击恢复联动回到剪辑。") :
      diff > 0 ? t(diff + " frames past the last frame of this shot.", "比镜头最后一帧晚 " + diff + " 帧。") :
      t("Inspecting the original. Relink to follow the timeline.", "正在独立查看原素材。点击恢复联动跟随时间线。"));
  } else if (!shot.match) {
    write("hint", t("Candidate only. Review this shot before using it in an export.", "右侧仅为候选镜头，确认后才会用于导出。"));
  } else {
    write("hint", t("Original footage available · " + before + " frames before this cut and " + after + " after. Drag the right slider to explore.",
      "原素材还保留了入点前 " + before + " 帧和出点后 " + after + " 帧。拖动右侧滑块查看。"));
  }
}

function revealShot() {
  // Only move the list, leaving the page and any horizontal scroll untouched.
  const list = el("shotList");
  const row = el("shots").children[index].getBoundingClientRect();
  const top = list.querySelector("th")!.getBoundingClientRect().bottom;
  const bottom = list.getBoundingClientRect().top + list.clientTop + list.clientHeight;
  if (row.top < top) list.scrollTop -= Math.ceil(top - row.top);
  else if (row.bottom > bottom) list.scrollTop += Math.ceil(row.bottom - bottom);
}

function update(n: number) {
  frame = Math.min(edit.reference.frameCount - 1, Math.max(0,n));
  if (frame < edit.segments[index].start || frame >= edit.segments[index].end) {
    index = edit.segments.findIndex(shot => shot.end > frame);
  }
  if (!el("shots").children[index].classList.contains("current")) {
    for (const id of ["strip","shots"]) {
      el(id).querySelector(".current")?.classList.remove("current");
      el(id).children[index].classList.add("current");
    }
    write("shotPosition", (index + 1) + " / " + edit.segments.length);
    button("prevShot").disabled = index === 0;
    button("nextShot").disabled = index === edit.segments.length - 1;
    revealShot();
  }
  button("split").disabled = frame === edit.segments[index].start;
  range("playhead", frame, edit.reference.frameCount - 1);
  el("needle").style.left = frame * 100 / edit.reference.frameCount + "%";
  write("refTime", time(frame));
  renderSource();
}

function identifyPlay() {
  const label = ref.paused ? t("Play","播放") : t("Pause","暂停");
  button("play").setAttribute("aria-label", label);
  button("play").title = label;
  el("playShape").setAttribute("d", ref.paused ? "M6 4v16l13-8z" : "M6 5h4v14H6zm8 0h4v14h-4z");
}
function tick() {
  if (ref.paused) return;
  const n = Math.floor(ref.currentTime * edit.reference.fps);
  if (frame !== n) update(n);
  animation = requestAnimationFrame(tick);
}
ref.onplay = () => { identifyPlay(); cancelAnimationFrame(animation); tick(); };
ref.onpause = () => {
  identifyPlay();
  cancelAnimationFrame(animation);
  if (ref.isConnected && ref.paused && !ref.seeking && inspect === null && edit) update(Math.floor(ref.currentTime * edit.reference.fps));
};
ref.onended = () => update(edit.reference.frameCount - 1);

export function jump(n: number) {
  ref.pause();
  inspect = null;
  update(n);
  seek(ref, edit.reference.id, frame);
}
async function play() {
  if (!ref.paused) { ref.pause(); return; }
  if (frame === edit.reference.frameCount - 1) jump(0);
  if (inspect !== null) { inspect = null; renderSource(); }
  try { await ref.play(); } catch (e) {
    if ((e as Error).name !== "AbortError") write("hint", t("This video cannot play in the preview.", "浏览器无法预览播放该视频。"));
  }
}
function look(n: number | null) {
  ref.pause();
  inspect = n;
  renderSource();
}
input("playhead").oninput = () => jump(input("playhead").valueAsNumber);
input("scan").oninput = () => look(input("scan").valueAsNumber);
button("handle").onclick = () => {
  const s = edit.segments[index], c = s.match || s.alternatives[0];
  look(Math.max(0, c.sourceStart - Math.round(2 * edit.reference.fps)));
};
button("resetShot").onclick = () => look(null);
button("prev").onclick = () => jump(frame-1);
button("next").onclick = () => jump(frame+1);
function stepShot(direction: number) {
  const shot = edit.segments[index + direction];
  if (shot) jump(shot.start);
}
button("prevShot").onclick = () => stepShot(-1);
button("nextShot").onclick = () => stepShot(1);
button("play").onclick = play;
ref.onclick = play;
document.addEventListener("keydown", e => {
  if (!ref.isConnected || !edit || el("workspace").hidden || document.querySelector("dialog[open]") || e.metaKey || e.altKey || e.ctrlKey) return;
  if ((e.target as HTMLElement).matches("input:not(#playhead),select,textarea,a") || (e.code === "Space" && e.target instanceof HTMLButtonElement)) return;
  if (e.shiftKey && e.key === "ArrowLeft") stepShot(-1);
  else if (e.shiftKey && e.key === "ArrowRight") stepShot(1);
  else if (e.code === "Space") { if (!e.repeat) void play(); }
  else if (e.target === input("playhead")) return;
  else if (e.key === "ArrowLeft") jump(frame-1);
  else if (e.key === "ArrowRight") jump(frame+1);
  else return;
  e.preventDefault();
});

function filmstrip(shot: Segment, stripWidth: number) {
  const frames = previews.filter(p => p.frame >= shot.start && p.frame < shot.end);
  if (!frames.length) return;
  const group = document.createElement("div");
  group.className = "film";
  const width = (shot.end - shot.start) / edit.reference.frameCount * stripWidth;
  const count = Math.min(frames.length, Math.max(1, Math.round(width / (edit.portrait?27:80))));
  for (let n = 0; n < count; n++) {
    const {image} = frames[Math.floor((n + .5) * frames.length / count)];
    const tile = document.createElement("canvas");
    tile.width = image.width;
    tile.height = image.height;
    tile.getContext("2d")!.putImageData(image, 0, 0);
    if (edit.portrait) {
      const portrait=document.createElement("canvas");
      portrait.width=Math.round(image.height*9/16);
      portrait.height=image.height;
      portrait.getContext("2d")!.drawImage(tile,0,0,portrait.width,portrait.height);
      group.append(portrait);
    } else group.append(tile);
  }
  return group;
}
function drawRows() {
  const table = el<HTMLTableSectionElement>("shots");
  const strip = el("strip");
  const stripWidth = strip.offsetWidth;
  table.replaceChildren();
  strip.replaceChildren();
  for (const [i, shot] of edit.segments.entries()) {
    const m = shot.match, n = String(i+1).padStart(2,"0");
    const name = m ? source(m.sourceId).name : altText(shot);
    const start = m?.sourceStart ?? (shot.status === "kept" ? shot.start : null);
    const tab = document.createElement("button"), caption = document.createElement("span");
    caption.textContent = n + "   " + name;
    tab.title = n + " · " + name;
    tab.style.flex = String(shot.end - shot.start) + " 1 0";
    tab.style.setProperty("--tone", color(m));
    const film = filmstrip(shot, stripWidth);
    if (film) tab.append(film);
    tab.append(caption);
    tab.onclick = () => jump(shot.start);
    strip.append(tab);
    const row = table.insertRow();
    row.onclick = () => jump(shot.start);
    for (const text of [n, time(shot.start), shot.status === "kept" ? edit.reference.name : name,
      start === null ? "—" : time(start), start === null ? "—" : time(start + shot.end - shot.start),
      !m ? altText(shot) : m.cropPath ? t("Tracked","移动取景") : m.manual ? t("Manual", "手动") : (100*m.score).toFixed(1)+"%"]) {
      row.insertCell().textContent = text;
    }
    const dot = document.createElement("i");
    dot.style.background = color(m);
    row.cells[2].prepend(dot);
    const review = document.createElement("button");
    review.textContent = t("Review","复核");
    review.className = "small";
    review.onclick = e => { e.stopPropagation(); jump(shot.start); openReview(); };
    row.insertCell().append(review);
  }
}
export function redraw() {
  if (!edit) return;
  const {reference:r, sources, segments} = edit;
  show("zip", isSample);
  const moving = isSample && wideExercise() && r.name==="tracking.mp4";
  show("omitTake", isSample && wideExercise() && !!edit.portrait && !moving);
  show("movingDemo", isSample && wideExercise() && sources.some(s=>s.name==="geese.mp4"));
  write("movingDemo", moving ? t("Fixed crop demo","固定取景示例") : t("Moving crop demo","移动取景示例"));
  write("omitTake",sources.some(s=>s.name==="geese.mp4") ?
    t("Try without geese.mp4","试试缺少雁群原片") : t("Reset sample","重置示例"));
  show("example", hasSample() && !isSample);
  show("demo", isSample);
  const { pending, kept, linked } = reviewCounts(segments);
  const demoGap = isSample && wideExercise() && !sources.some(s=>s.name==="geese.mp4");
  const canTrack = !!edit.portrait && !demoGap && (!!pending || (!isSample && segments.some(canRefine)));
  const issue = canTrack ? motionIssue(edit) : null;
  show("findMotion", canTrack && !issue);
  write("findMotion", pending ? t("Track moving crops","查找移动取景") : t("Recheck framing","复核取景框"));
  show("trackingLimit", !!pending && !!issue);
  if (issue) write("trackingLimit", explain(issue));
  show("addTakes", !!edit.portrait && !!pending && !moving);
  write("addTakes",demoGap ? t("Find the missing take","找回雁群原片") : t("Add missing takes","补入缺失原片"));
  const clockSample = isSample && clockExercise();
  document.title = edit.portrait ? t("Recover a landscape cut from a vertical edit · SpliceBack","竖屏成片找回横屏画面 · SpliceBack") :
    t("SpliceBack · Recover a video timeline","SpliceBack · 找回剪辑时间线");
  el("workspace").classList.toggle("wide",!!edit.portrait);
  dialog("review").classList.toggle("wide",!!edit.portrait);
  show("wideStrip",!!edit.portrait);
  const rough=!!edit.portrait && !!(pending+kept) && !!roughCutPlan(edit);
  show("rough",rough);
  show("goCut",!rough);
  const wideReady=!!edit.portrait && !pending && !kept && !mp4Limit(edit);
  button("goCut").classList.toggle("accent",wideReady);
  button("export").classList.toggle("accent",!wideReady && !rough);
  write("goCut",wideReady?t("Make wide MP4","制作横屏 MP4"):t("Trim shots","改剪"));
  write("title", !isSample ? r.name : moving ? t("Moving crop","移动取景") : edit.portrait ? t("City to station","从城市到车站") : clockSample ? t("Pendulum clock","机械钟") :
    r.name === "crossing.mp4" ? t("Street crossing", "雁群过马路") : t("The coastal drive", "一路向海"));
  write("spec", r.width + " × " + r.height + "   ·   " + Number(r.fps.toFixed(3)) + " fps");
  write("total", time(r.frameCount));
  write("counts", t(segments.length+" shots  ·  "+sources.length+" sources", segments.length+" 个镜头  ·  "+sources.length+" 份素材"));
  show("shotNav", segments.length > 8);
  show("pending", pending > 0);
  button("goCut").disabled = pending + kept > 0;
  button("goCut").title = pending + kept ?
    t("Assign original footage to every shot before trimming.","请先为每个镜头指定原片，包括沿用成片的镜头。") :
    edit.portrait && !wideReady ? t("Trim this shot and review export limits.","调整镜头时长并查看导出限制。") :
    t("Trim this shot and make an MP4.","调整镜头时长并生成 MP4。");
  show("changed",changed() || trimsChanged());
  const solved = clockSample && segments.length === 1 && linked === 1;
  write("editorTitle",edit.portrait ? t("What’s outside the vertical cut?","竖屏之外，原来还有什么？") :
    clockSample && pending ? t("Did the clock skip a frame?", "钟摆这里跳了一帧吗？") :
    solved ? t("One linked shot", "已关联成一个镜头") : t("Recover your timeline","找回剪辑时间线"));
  write("introHint", moving && pending ?
    t("Track the moving crops and check each range. The green box follows the vertical frame.",
      "点击「查找移动取景」，逐段核对绿色框是否跟着竖屏画面移动。") : edit.portrait ?
    rough ? t("Try a wide rough cut. Unlinked shots stay vertical with black sides.",
      "可以先导出横屏粗剪。未关联的片段保留竖屏画面，两侧留黑。") :
    hasTrims() ? t("Timeline export uses the original timing. Choose "+button("goCut").textContent+" to return to your trims.",
      "时间线导出沿用原时长。点「"+button("goCut").textContent+"」回到修剪后的版本。") :
    pending+kept ? t("Link every shot to wide takes of one size before rendering.","请先为每个镜头关联尺寸一致的横屏原片。") :
    !wideReady ? t("Choose Trim shots to check MP4 export limits.","点「改剪」查看 MP4 导出限制。") :
      t("Press play to compare both cuts. The green box shows the estimated crop.",
        "点播放对照两版，绿色框标出估计的取景范围。") : solved ? t("All 80 frames are linked. Try Trim shots to bring back two seconds.",
    "80 帧已关联。点「改剪」，试着把开头加回两秒。") :
    clockSample && pending ? t("A compressed export and the original recording. Can you spot the cut?",
      "对照压缩成片和实拍原片，看看这个切点是否真的存在。") : pending + kept ?
    t("Choose a source for every shot to unlock trimming. You can still export this timeline.",
      "每段都指定原片后可改剪。现在也可以导出时间线。") :
    hasTrims() ? t("Review uses the original timing. Choose Trim shots to return to your changes.",
      "复核和时间线导出沿用原时长。点「改剪」继续调整和生成新片。") :
    t("Turn a finished video and its source footage back into an editable cut.",
      "用一条成片和一组原素材，重建可编辑的视频轨道。"));
  el("result").classList.toggle("warn", !!pending);
  write("result", pending ? t(pending+" to review",pending+" 段待确认") :
    kept ? t("✓ "+linked+" linked · "+kept+" kept","✓ 已链接 "+linked+" 段 · 沿用成片 "+kept+" 段") :
    t("✓ "+segments.length+" / "+segments.length+" linked","✓ 已链接 "+segments.length+" / "+segments.length));
  const ruler = el("ruler");
  ruler.replaceChildren();
  for (let i=0; i<=5; i++) {
    const mark = document.createElement("span");
    const stamp = time(Math.round(r.frameCount * i/5));
    mark.textContent = stamp.slice(r.frameCount / r.fps >= 3600 ? 0 : 3, r.frameCount / r.fps < 5 ? 11 : 8);
    ruler.append(mark);
  }
  refreshJoins();
  drawRows();
  index = 0;
  button("undo").disabled = !history.length;
  identifyPlay();
  update(frame);
}

export function releaseMedia() {
  ref.pause();
  for (const url of urls.values()) URL.revokeObjectURL(url);
  urls.clear();
  media = [];
  for (const player of [ref,take,first,compare]) {
    player.removeAttribute("src");
    player.load();
  }
  history = [];
  previews = [];
  options = [];
  joins = available = [];
  scanBase = undefined;
  combined = null;
}

export function openEdit(project: Project, onMedia: (files:File[]) => void) {
  const {edit:result,files,sample,stills,frame:position,joins:hints} = project;
  media = files;
  syncFiles = onMedia;
  drawCrop=true;
  joins = hints;
  scanBase = hints === null ? result : undefined;
  checked = false;
  combined = null;
  ref.pause();
  for (const url of urls.values()) URL.revokeObjectURL(url);
  urls = new Map([result.reference,...result.sources].map((clip,i) => [clip.id, URL.createObjectURL(files[i])]));
  edit = result;
  checkpoint = result;
  previews = stills;
  show("workspace", true);
  history = [];
  frame = position;
  index = 0;
  inspect = null;
  isSample = sample;
  seek(ref, edit.reference.id, frame);
  redraw();
}

function revise(revision: Edit) {
  if (revision === edit) return;
  ref.pause();
  history.push(edit);
  if (history.length > 50) history.shift();
  edit = revision;
  inspect = null;
  redraw();
}
// Adding takes is one undo step. Files are append-only between undos,
// so ordinary shot edits never need their own copies of the file list.
export function addTakes(revision:Edit, files:File[]) {
  const extra = revision.sources.slice(edit.sources.length);
  if (extra.length) {
    const added = extra.map(clip => files.find(f => f.name === clip.name)!);
    if (added.some(file=>!file)) throw new Error("SESSION_FILES");
    extra.forEach((clip,i) => urls.set(clip.id,URL.createObjectURL(added[i])));
    media = media.concat(added);
    syncFiles(media);
  }
  revise(revision);
}
button("undo").onclick = () => {
  if (history.length) {
    ref.pause();
    const previous = history.pop()!;
    if (previous.sources.length < edit.sources.length) {
      for (const clip of edit.sources.slice(previous.sources.length)) {
        const url = urls.get(clip.id)!;
        for (const player of [take,compare]) {
          if (player.src === url) {
            player.removeAttribute("src");
            player.load();
          }
        }
        URL.revokeObjectURL(url);
        urls.delete(clip.id);
      }
      media = media.slice(0,previous.sources.length+1);
      syncFiles(media);
    }
    edit = previous;
    inspect = null;
    redraw();
  }
};
button("split").onclick = () => revise(splitAt(edit,index,frame));

const choice = el<HTMLSelectElement>("choice");
let options: Array<Candidate|null> = [];
const probe = input("probe");
const first = video("first"), compare = video("take");
const delta = el<HTMLCanvasElement>("delta");
// The live suggestions refer to immutable shot objects. After a split or
// an individual decision the original group vanishes. Undo restores it.
let joins: Join[] | null = [];
let available: Join[] = [];
let combined: Join | null = null;
let savedProbe = 0;
let checked = false;

// Scan the original reopened edit. A manual split must never become a
// proposed join, and Undo can restore a group edited before the scan.
let scanBase: Edit | undefined;
export function joinInput() { return scanBase; }

function refreshJoins() {
  const active = new Map(joinGroups(edit.segments).map(parts=>[parts[0],parts]));
  function intact(parts:Segment[]) {
    const current = active.get(parts[0]);
    return current?.length === parts.length && parts.every((s,i)=>s===current[i]);
  }
  available = (joins ?? []).filter(j=>intact(j.parts));
  const canScan = !!scanBase && joinGroups(scanBase.segments).some(intact);
  show("findJoins", canScan);
  show("joins", available.length > 0);
  const n = available.length;
  show("joinBar",canScan || n>0 || (checked && active.size>0));
  write("joins",t("Review together","一起复核") + (n>1 ? " · "+n : ""));
  write("joinNote",canScan ? t("Recheck footage for adjacent shots that might belong together.",
    "可重查素材，看看相邻片段能否合并。") :
    n ? t("Some unresolved shots may be continuous. Step across each cut before linking.",
      "有些待确认片段可能是连续的。请逐帧核对切点，再决定是否合并。") :
    t("No continuous groups found","没找到可一起复核的片段"));
}

export function receiveJoins(suggestions: Join[]) {
  if (!scanBase) return;
  const lookup = new Map(scanBase.segments.map(s=>[s.start,s]));
  joins = suggestions.map(({parts,match})=>({parts:parts.map(s=>lookup.get(s.start)!),match}));
  scanBase = undefined;
  checked = true;
  refreshJoins();
  if (available.length) reviewGroup();
}

function groupName(join: Join) {
  const first = edit.segments.indexOf(join.parts[0]) + 1;
  return first + "–" + (first + join.parts.length - 1);
}

function inspectFrame(n: number) {
  if (!combined) return;
  probe.valueAsNumber = n;
  preview();
}

function compareTogether(group: Join) {
  const {parts,match} = group;
  const start = parts[0].start;
  const total = parts.at(-1)!.end - start;
  savedProbe = probe.valueAsNumber;
  combined = group;
  show("singleReview",false);
  show("joinPreview",true);
  show("nextGroup",available.length>1);
  write("reviewTitle", t("Compare shots ","一起复核镜头 ") + groupName(group));
  write("joinSource",source(match.sourceId).name);
  write("joinRange", t("Source frames ","原片帧 ") + "[" + match.sourceStart + ", " + (match.sourceStart+total) + ")");
  write("joinConfirm",t("Join & link "+parts.length+" shots","合并并关联 "+parts.length+" 段"));
  const seams = el("seams");
  seams.setAttribute("aria-label",t("Cuts to inspect","待核对的切点"));
  seams.replaceChildren();
  for (const part of parts.slice(1)) {
    const b = document.createElement("button");
    b.className = "small";
    b.textContent = t("Cut at ","切点 ") + time(part.start);
    b.onclick = ()=>inspectFrame(part.start - start);
    seams.append(b);
  }
  range("probe",parts[1].start-start,total-1);
  preview();
  probe.focus();
}

function reviewGroup(from = frame) {
  const group = available.find(g=>g.parts.at(-1)!.end>from) ?? available[0];
  if (!group) return;
  jump(group.parts[0].start);
  openReview();
  compareTogether(group);
}
button("joins").onclick = ()=>reviewGroup();
button("nextGroup").onclick = ()=>{
  if (combined) reviewGroup(combined.parts.at(-1)!.end);
};
button("joinLeft").onclick = ()=>inspectFrame(probe.valueAsNumber-1);
button("joinRight").onclick = ()=>inspectFrame(probe.valueAsNumber+1);
button("single").onclick = ()=>{
  combined = null;
  show("joinPreview",false);
  show("singleReview",true);
  write("reviewTitle",t("Review shot ","复核镜头 ") + (index+1));
  const s = edit.segments[index];
  range("probe",savedProbe,s.end-s.start-1);
  preview();
  choice.focus();
};
button("joinConfirm").onclick = ()=>{
  if (!combined || !dialog("review").open) return;
  const group = combined;
  combined = null;
  revise(joinShots(edit,group));
  dialog("review").close();
};

dialog("review").onclose = () => {
  combined = null;
  revealShot();
};
function reviewNext() {
  const shots = edit.segments;
  for (let i = 1; i <= shots.length; i++) {
    const s = shots[(index + i) % shots.length];
    if (needsReview(s)) { jump(s.start); openReview(); return; }
  }
}
button("pending").onclick = reviewNext;
export function reviewAt(n: number) {
  jump(n);
  openReview();
}
function openReview() {
  const s = edit.segments[index];
  combined = null;
  show("singleReview",true);
  show("joinPreview",false);
  const group = available.find(g=>g.parts.includes(s));
  show("joinOffer",!!group);
  if (group) {
    write("showJoin",t("Compare shots ","一起复核镜头 ") + groupName(group));
    button("showJoin").onclick = ()=>compareTogether(group);
  } else button("showJoin").onclick = null;
  write("reviewTitle", t("Review shot ", "复核镜头 ") + (index+1));
  show("applyNext", needsReview(s) && edit.segments.some(other => other !== s && needsReview(other)));
  button("applyNext").title = t("Apply to this shot and review the next unresolved shot",
    "应用到当前镜头，并复核下一处待确认的镜头");
  show("rankingHint", needsReview(s) && s.alternatives.some(c => !c.manual));
  range("probe", 0, s.end - s.start - 1);
  button("diff").setAttribute("aria-pressed","false");
  choice.replaceChildren();
  options = [];
  function add(label: string, c: Candidate | null) {
    choice.add(new Option(label, String(options.length)));
    options.push(c);
  }
  for (const c of [s.match,...s.alternatives]) {
    if (c) add(source(c.sourceId).name + "  ·  " + time(c.sourceStart) + "  ·  " +
      (c.cropPath ? t("Moving crop","移动取景") : c.manual ? t("Manual","手动") : (100*c.score).toFixed(1)+"%"), c);
  }
  add(t("Use the finished export","沿用成片"), null);
  if (s.status === "kept") choice.selectedIndex = options.length - 1;
  for (const clip of edit.sources) {
    if (clip.frameCount >= s.end-s.start) add(clip.name, {sourceId:clip.id,sourceStart:0,score:0,manual:true});
  }
  select();
  // Move focus off Apply so another keypress can't confirm the new suggestion.
  if (dialog("review").open) choice.focus();
  else dialog("review").showModal();
}
function select() {
  const c = options[choice.selectedIndex];
  show("offsetField", !!c);
  if (c) {
    const s = edit.segments[index];
    input("frame").max = String(source(c.sourceId).frameCount - (s.end-s.start));
    input("frame").valueAsNumber = c.sourceStart;
  } else button("diff").setAttribute("aria-pressed","false");
  button("diff").disabled = !c;
  preview();
}
function reviewedCrop() {
  const c=options[choice.selectedIndex];
  if (c?.cropPath && c.sourceStart!==input("frame").valueAsNumber) return;
  return cropAt(c,probe.valueAsNumber);
}
function compareFrames() {
  if (!button("diff").disabled && button("diff").getAttribute("aria-pressed") === "true" &&
      !first.seeking && !compare.seeking && first.readyState >= 2 && compare.readyState >= 2) {
    difference(first, compare, delta, reviewedCrop());
    delta.hidden = false;
  }
}
first.onseeked = compare.onseeked = compareFrames;
function compareHint() {
  const diff = button("diff").getAttribute("aria-pressed") === "true";
  if (!diff) delta.hidden = true;
  const focused=options[choice.selectedIndex];
  const x=reviewedCrop();
  drawWindow("reviewCrop",diff ? null : focused,x);
  if (edit.portrait && focused) {
    write("compareHint",focused.cropPath && x===undefined ?
      t("Changing the in point removes the tracked crop. Restore the original in point to keep it.",
        "更改入点会移除此取景轨迹，恢复原入点可保留。") :
      x===undefined ?
      t("No crop estimate. Compare the two frames directly.","没有估计取景位置。请直接对照两个画面。") :
      diff ? t("Difference inside the estimated crop · amplified 4×","只显示取景框内的差异，放大 4 倍。") :
        t("The green box estimates the original crop. Check the timing at both ends.",
          "绿色框标记估计取景区域，请核对镜头首尾的时间位置。"));
    return;
  }
  if (!combined && !options[choice.selectedIndex]) {
    write("compareHint", t("Both sides show the finished video. Apply to keep this shot and mark it reviewed.",
      "两侧均为成片画面。应用此选择即可沿用成片，完成本镜头的复核。"));
    return;
  }
  write("compareHint", diff ? t("Bright areas on the right show changes, amplified 4×. Compression and subtitles also show up.",
    "右侧将差异放大 4 倍，越亮表示差异越大。压缩噪声和字幕也会显示。") :
    t("Scrub to compare the finished shot (left) and proposed take (right). The in point stays fixed.",
      "拖动上方滑块，同时查看左侧成片和右侧候选素材。入点保持不变。"));
}
button("diff").onclick = () => {
  const diff = button("diff");
  diff.setAttribute("aria-pressed", String(diff.getAttribute("aria-pressed") !== "true"));
  compareHint();
  compareFrames();
};
function preview() {
  const field = input("frame"), c = combined?.match ?? options[choice.selectedIndex];
  const n = probe.valueAsNumber, shot = combined?.parts[0] ?? edit.segments[index];
  const length = (combined?.parts.at(-1)?.end ?? shot.end) - shot.start;
  probe.disabled = !combined && !!c && (!field.value || !field.validity.valid);
  button("apply").disabled = button("applyNext").disabled = probe.disabled;
  button("diff").disabled = !c || probe.disabled || (!!edit.portrait && reviewedCrop()===undefined);
  if (button("diff").disabled && !probe.disabled) button("diff").setAttribute("aria-pressed","false");
  if (probe.disabled) {
    delta.hidden = true;
    write("compareHint",t("Enter a whole frame between 0 and " + field.max + ".",
      "请输入 0 至 " + field.max + " 之间的整数帧号。"));
    return;
  }
  delta.hidden = true;
  if (combined) {
    button("joinLeft").disabled = n === 0;
    button("joinRight").disabled = n === length-1;
    write("joinFrame",t("Edit ","成片 ") + (shot.start+n) + t(" · Source "," · 原片 ") + (combined.match.sourceStart+n));
    const seams = el("seams").children;
    for (let i=0; i<seams.length; i++) {
      seams[i].setAttribute("aria-pressed",String(combined.parts[i+1].start === shot.start+n));
    }
  }
  compareHint();
  range("probe", n, length-1);
  write("compareAt", (n+1)+" / "+length);
  seek(first, edit.reference.id, shot.start + n);
  if (!c) { seek(compare, edit.reference.id, shot.start + n); return; }
  if (!combined) range("offset", field.valueAsNumber, Number(field.max));
  seek(compare, c.sourceId, (combined ? c.sourceStart : field.valueAsNumber) + n);
  compareFrames();
}
probe.oninput = preview;
choice.onchange = select;
input("offset").oninput = () => { input("frame").value = input("offset").value; preview(); };
input("frame").oninput = preview;
function applyShot(advance: boolean) {
  if (combined || !dialog("review").open) return;
  const c = options[choice.selectedIndex];
  const pos = input("frame").valueAsNumber;
  const match = c && (pos === c.sourceStart ? c :
    {sourceId:c.sourceId, sourceStart:pos, score:0, manual:true,
      ...(c.cropX===undefined ? {} : {cropX:c.cropX})});
  revise(assign(edit,index,match));
  if (advance) reviewNext();
  else dialog("review").close();
}
button("apply").onclick = () => applyShot(false);
button("applyNext").onclick = event => {
  // A double-click should never accept the next suggestion as well.
  if (event.detail <= 1) applyShot(true);
};
