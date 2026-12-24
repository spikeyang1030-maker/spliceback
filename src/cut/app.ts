import { isUhd } from "../core/portrait-geometry.ts";
import { originalSizePlan } from "../core/export.ts";
import { hasSample, wideExercise, clockExercise, reopenSample, sampleMedia } from "../sample.ts";
import { bindSave } from "../save-project.ts";
import { activate, onCutReady, review, unsaved, type Project } from "../workspace.ts";
import { mp4Limit, recut } from "../core/recut.ts";
import { MAX_SESSION_BYTES,inspectSession,restoreSession,saveSession } from "../core/session.ts";
import type { Adjustment } from "../core/recut.ts";
import type { Edit, Still } from "../core/types.ts";
import { button,dialog,el,explain,input,save,show,t,translateLabels,video,write } from "./view.ts";
import { invalidate,localWorker,outputInfo,portraitWarning,project,render } from "./output.ts";
import { checkTakes, clearSound, selectTake } from "./source-sound.ts";
import { pause,playShot,release,shot } from "./preview.ts";

declare const WORKER_SOURCE:string;
declare const FIELD:boolean;
declare const SOUND_DEMO:boolean;


let loaded:Project|undefined;
let original:Edit, changes:Adjustment[], sources:File[];
let sample=false, index=0, task:Worker|undefined;
let problem:{code:string;name:string;pending?:Project}|undefined;
const strip=el("shots");
const pad=(n:number)=>String(n).padStart(2,"0");
const seconds=(n:number)=> (n/original.reference.fps).toFixed(2);
const number=(n:number)=> (n>0?"+":"")+Number(seconds(n))+"s";
const edited=()=>recut(original,changes);

function bounds() {
  const s=original.segments[index], match=s.match!, a=changes[index];
  const sourceIndex=original.sources.findIndex(c=>c.id===match.sourceId);
  const first=match.sourceStart, last=first+s.end-s.start;
  return {first,last, start:first-a.before,end:last+a.after,
    source:original.sources[sourceIndex],media:sources[sourceIndex]};
}
function slider(id:"in"|"out",value:number,min:number,max:number) {
  const field=input(id);
  field.min=String(min); field.max=String(max); field.value=String(value);
  field.style.setProperty("--pct",100*(value-min)/Math.max(1,max-min)+"%");
  field.setAttribute("aria-label",id==="in"?t("First frame","起点帧"):t("End, exclusive","终点帧，不含"));
  field.setAttribute("aria-valuetext",seconds(value)+" s");
  button(id+"Minus").disabled=value===min;
  button(id+"Plus").disabled=value===max;
  for(const step of ["Minus","Plus"]) {
    const label=(id==="in"?t("Start","起点"):t("End","终点"))+
      (step==="Minus"?t(" one frame earlier","提前一帧"):t(" one frame later","推迟一帧"));
    button(id+step).setAttribute("aria-label",label);
    button(id+step).title=label;
  }
}
function draw(edge:"in"|"out"="in") {
  const {first,last,start,end,source,media}=bounds();
  show("changed",unsaved());
  const {fps,frameCount}=original.reference;
  const {before,after}=changes[index];
  const edit=edited();
  const total=edit.reference.frameCount;
  write("duration",seconds(frameCount)+" s → "+seconds(total)+" s");
  write("current",t("Shot ","镜头 ")+pad(index+1)+" / "+pad(changes.length));
  write("source",source.name+" · "+fps.toFixed(2)+" fps");
  el("source").title=source.name;
  button("reset").disabled=!(before||after);
  const earlier=Math.min(Math.round(2*fps),first);
  const restore=before===earlier && earlier>0;
  const blocked=(restore?first:first-earlier)>=end;
  button("bring").disabled=blocked || (!earlier && !before);
  write("bring",blocked?t("Move the end later first","请先将终点后移"):
    restore || (!earlier&&before)?t("Restore original start","恢复原始起点"):
    !earlier?t("Already at the first frame","已到原片开头"):
    earlier===2*fps?t("Bring back 2 seconds","加回两秒"):t("Bring back ","加回 ")+seconds(earlier)+t(" seconds"," 秒"));
  write("first",seconds(start)+t(" s · frame "," 秒 · 第 ")+start+t(""," 帧"));
  write("last",seconds(end)+t(" s · before "," 秒 · 第 ")+end+t(""," 帧前"));
  for(const [id,a,b] of [["old",first,last],["new",start,end]] as const) {
    const style=el(id).style;
    style.left=100*a/source.frameCount+"%";
    style.width=100*(b-a)/source.frameCount+"%";
  }
  el("first").classList.toggle("changed",before!==0);
  el("last").classList.toggle("changed",after!==0);
  slider("in",start,0,end-1);
  slider("out",end,start+1,source.frameCount);
  const hint=before||after ? t("Shot length ","本段时长 ")+seconds(end-start)+" s · "+
    t("Full cut ","整片 ")+seconds(total)+" s" :
    t("Available before this shot ","入点前还有 ")+seconds(first)+" s · "+t("after ","出点后 ")+seconds(source.frameCount-last)+" s";
  write("guidepost",hint);
  write("summary",(sample?t("Demo","示例"):original.reference.name)+" · "+changes.length+t(" shots"," 段")+
    " · "+total+t(" frames"," 帧"));
  const example=clockExercise()?t("Bring back two seconds before the clock shot. Play it, then save an MP4.",
    "把钟摆镜头的开头加回两秒，播放核对后就可以生成 MP4。"):SOUND_DEMO?t("Turn on the speaker, then bring back two seconds to hear the van honk twice.",
    "打开扬声器，再点「加回两秒」，听小车按两声喇叭。"):FIELD?t("From a 360p edit to 720p. Bring back two seconds of the geese crossing.",
    "从 360p 成片找回 720p 原片，看看雁群过马路的前两秒。"):
    t("Recover a cut from the original takes. Start the lighthouse shot two seconds earlier.",
    "用成片和原素材找回剪点，把灯塔镜头提前两秒。");
  if(SOUND_DEMO) write("headline",sample?t("Can you hear the van?","能听到小车的喇叭声吗？"):
    t("Lost the project? Extend the shot.","工程丢了，镜头还能加长吗？"));
  if (original.portrait) document.title=t("Export a landscape cut · SpliceBack","导出横屏画面 · SpliceBack");
  const fallback=original.portrait && !originalSizePlan(edit,"mlt")?.available;
  if (original.portrait) write("headline",fallback?t("Check the take sizes","核对原片尺寸"):
    t("Export the full landscape cut","导出完整横屏画面"));
  else if (!SOUND_DEMO) write("headline",t("Lost the project? Extend the shot.","工程丢了，镜头还能加长吗？"));
  // The second horn and its reflection must still be inside the shot.
  const hearAgain=sample && SOUND_DEMO && source.name==="moonrise.mp4" && start===14 && end>=51;
  const limit=mp4Limit(edit);
  write("tagline",fallback ? portraitWarning() :
    !limit && isUhd(source) ? t("4K MP4 · 3840 × 2160. Up to 30 seconds at 30 fps. If encoding fails, choose Get project.",
      "4K 横屏 MP4 · 3840 × 2160，最长 30 秒，最高 30 fps。若浏览器无法编码，可点「导出剪辑工程」。") :
    original.portrait && limit ?
    t("Choose Get project to keep editing at the original size in Shotcut.","点「导出剪辑工程」，按原片尺寸在 Shotcut 中继续剪辑。") :
    original.portrait ? t("Check the wide shots, then render an MP4. Trimming is optional.",
    "核对每个横屏镜头后，可以直接生成 MP4，也可以先调整镜头时长。") : hearAgain?t("Replay with the speaker on. Choose MP4 with take audio to keep both honks.",
    "打开扬声器重听这一段。点「生成原声 MP4」保留这两声喇叭。"):
    sample && !changes.some(c=>c.before || c.after)?example:
    t("Choose a shot, move its edges and check every match before exporting.","选择镜头，移动起点或终点。导出前请核对每个剪点。"));
  updateTile(strip.children[index] as HTMLElement,start,end,before,after);
  shot(source,media,start,end,first,last,edge);
  selectTake(source.id);
  outputInfo(edit);
}

function updateTile(tile:HTMLElement,start:number,end:number,before:number,after:number) {
  tile.style.flexGrow=String(end-start);
  tile.style.setProperty("--before",Math.min(100,100*Math.max(0,before)/(end-start))+"%");
  tile.style.setProperty("--after",Math.max(0,100-100*Math.max(0,after)/(end-start))+"%");
  const change=before+after;
  const badge=tile.querySelector("b")!;
  badge.hidden=!(before||after);
  badge.textContent=number(change);
}

function select(n:number) {
  strip.children[index]?.setAttribute("aria-pressed","false");
  index=n;
  const chosen=strip.children[n] as HTMLElement;
  chosen.setAttribute("aria-pressed","true");
  const area=strip.getBoundingClientRect(), box=chosen.getBoundingClientRect();
  if(box.left<area.left||box.right>area.right)
    strip.scrollLeft+=box.left-area.left+(box.width-area.width)/2;
  draw();
}

function mount(stills:Still[],position?:number) {
  const list=document.createDocumentFragment();
  let i=0;
  for(const [n,s] of original.segments.entries()) {
    const tile=document.createElement("button");
    tile.className="tile";
    tile.style.flexGrow=String(s.end-s.start);
    tile.setAttribute("aria-pressed","false");
    tile.title=original.sources.find(c=>c.id===s.match!.sourceId)!.name;
    const number=document.createElement("span");
    number.textContent=pad(n+1);
    const extra=document.createElement("b");
    extra.hidden=true;
    const middle=(s.start+s.end-1)/2;
    while(i+1<stills.length && Math.abs(middle-stills[i+1].frame)<Math.abs(middle-stills[i].frame)) i++;
    const image=stills[i];
    const canvas=document.createElement("canvas");
    if(image&&image.frame>=s.start&&image.frame<s.end) {
      canvas.width=image.image.width;canvas.height=image.image.height;
      canvas.getContext("2d")?.putImageData(image.image,0,0);
    } else {canvas.width=1;canvas.height=1;}
    if (original.portrait && canvas.height>1) {
      const portrait=document.createElement("canvas");
      portrait.width=Math.round(canvas.height*9/16);
      portrait.height=canvas.height;
      portrait.className="upright";
      portrait.getContext("2d")!.drawImage(canvas,0,0,portrait.width,portrait.height);
      tile.append(portrait,number,extra);
    } else tile.append(canvas,number,extra);
    const {before,after}=changes[n];
    updateTile(tile,s.start-before,s.end+after,before,after);
    tile.onclick=()=>select(n);
    list.append(tile);
  }
  strip.replaceChildren(list);
  const focus=original.sources.find(c=>c.name===(FIELD?"geese.mp4":"moonrise.mp4"));
  const chosen=position===undefined ? (sample?original.segments.findIndex(s=>s.match?.sourceId===focus?.id):0) :
    original.segments.findIndex(s=>s.end>position);
  select(Math.max(0,chosen));
}

function adjust(before:number,after:number,edge:"in"|"out"="in") {
  const {first,last,source}=bounds();
  if (first-before<0 || last+after>source.frameCount || first-before>=last+after) return;
  if(before!==changes[index].before||after!==changes[index].after) {
    invalidate();
    changes[index]={before,after};
  }
  draw(edge);
}
for(const id of ["in","out"] as const) {
  const field=input(id);
  field.oninput=()=>{
    const {first,last}=bounds();
    const {before,after}=changes[index];
    if(id==="in") adjust(first-field.valueAsNumber,after);
    else adjust(before,field.valueAsNumber-last,"out");
  };
  button(id+"Minus").onclick=()=>{field.stepDown();field.dispatchEvent(new Event("input"));};
  button(id+"Plus").onclick=()=>{field.stepUp();field.dispatchEvent(new Event("input"));};
}
button("bring").onclick=()=>{
  const {first}=bounds();
  const earlier=Math.min(Math.round(2*original.reference.fps),first);
  const {before,after}=changes[index];
  adjust(before===earlier?0:earlier,after);
  playShot();
};
button("reset").onclick=()=>adjust(0,0);
button("project").onclick=()=>project(edited(),sources,sample);
button("render").onclick=()=>render(edited(),sources);
button("renderSound").onclick=()=>render(edited(),sources,true);
function selectedFrame() {
  const {start,end}=original.segments[index];
  return loaded!.frame>=start && loaded!.frame<end ? loaded!.frame : start;
}
bindSave(()=>{
  pause();
  video("result").pause();
  return {project:loaded!,edit:original,frame:selectedFrame()};
});
button("goEdit").onclick=()=>{
  if(!loaded || task) return;
  pause();
  video("result").pause();
  loaded.frame=selectedFrame();
  void review(loaded);
};
button("reviewHere").onclick=()=>{
  if(problem?.pending && !task && canReplace()) {
    pause();
    video("result").pause();
    void review(problem.pending);
  }
};

button("reviewMore").onclick=()=>{
  if(!task) button(problem?.pending?"reviewHere":"goEdit").click();
};

function finish() {
  task?.terminate();
  task=undefined;
  button("reviewMore").disabled=!loaded && !problem?.pending;
  show("desk",!!loaded);
  show("busy",false);
  button("lang").disabled=button("demo").disabled=button("open").disabled=false;
}
function showProblem() {
  button("reviewMore").disabled=!!task || (!loaded && !problem?.pending);
  show("problem",!!problem);
  if(!problem) return;
  const {code,name,pending}=problem;
  const unlinked=pending?.edit.segments.filter(s=>!s.match).length;
  write("error",[name,unlinked?t(unlinked+" regions need review before you can change the cut.",
    "还有 "+unlinked+" 段未指定原片，请先复核。"):explain(code)].filter(Boolean).join(" · "));
  show("review",!!pending);
  show("watch",hasSample() && !pending);
  const previous=loaded && (sample?t("the demo","示例"):original.reference.name);
  write("retained",previous ? t("Preview and downloads below still belong to "+previous+".",
    "已保留上一个项目「"+previous+"」。下方的预览和下载仍属于该项目。"):"");
}
button("sendReview").onclick=async()=>{
  const pending=problem?.pending;
  if(!pending) return;
  const {edit,files}=pending;
  button("sendReview").disabled=true;
  try {
    const first=edit.segments.find(s=>!s.match)!.start;
    const json=await saveSession(edit,files,first,pending.trims);
    if(problem?.pending===pending) save("review.spliceback.json",json,"application/json");
  } catch(error) {
    if(problem?.pending===pending) write("reviewError",explain((error as Error).message));
  } finally {button("sendReview").disabled=false;}
};
function fail(code:string,name="",pending?:Project) {
  finish();
  problem={code,name,pending};
  showProblem();
}
function canReplace() {
  return !unsaved() || confirm(t("Replace the current project? Unsaved review decisions and trims will be lost.",
    "替换项目会丢失未保存的复核进度和修剪。确认替换吗？"));
}
async function run(files:File[],demo=false,session?:File) {
  // A modal confirmation blocks animation frames. Pause first so playback
  // cannot cross the selected out point while the user decides.
  pause();
  video("result").pause();
  if(!canReplace()) return;
  // Keep the project selection for retries after a failed or cancelled load.
  // A successful load resets the entire form.
  if (hasSample()) {
    input("session").value="";
    updateRequired();
  }
  let restored: Awaited<ReturnType<typeof restoreSession>> | undefined;
  dialog("files").close();
  button("lang").disabled=button("demo").disabled=button("open").disabled=true;
  problem=undefined;
  write("reviewError","");
  showProblem();
  show("desk",false);
  button("reviewMore").disabled=true;
  show("busy",true);
  const bar=el<HTMLProgressElement>("progress");
  bar.value=0;
  const portrait=!session && (demo?wideExercise():input("fromPortrait").checked);
  write("phase",t("Recovering shots…","正在找回剪点…"));
  try {
    const worker=task=localWorker(WORKER_SOURCE);
    worker.onerror=()=>{if(task===worker)fail("BROWSER");};
    worker.onmessage=({data})=>{
      if(worker!==task)return;
      if(data.type==="error") {
        fail(data.message,data.file);
      } else if(data.type==="decode") {
        const step=data.step??data.index, total=data.total??files.length;
        bar.value=.85*(step+data.p)/total;
        write("phase",t("Reading video ","正在读取视频 ")+(step+1)+" / "+total);
      } else if(data.type==="match") {
        bar.value=.85+.12*data.p;
        write("phase",t("Looking for cuts…","正在查找剪点…"));
      } else if(data.type==="checking") {
        bar.value=.97;
        write("phase",t("Checking placements…","正在核对匹配结果…"));
      } else if(data.type==="done") {
        const edit:Edit=data.edit;
        const missing=edit.segments.find(s=>!s.match);
        const project:Project={edit,files,sample:demo,joins:data.joins,stills:data.stills,mix:data.mix,frame:missing?.start??restored?.frame??0,trims:restored?.trims};
        if(demo && !session && (wideExercise() || (missing && clockExercise()))) {
          finish();
          void review(project);
          return;
        }
        if(missing) {
          fail("RECUT_UNMATCHED",edit.reference.name,project);
          return;
        }
        load(project,restored?.frame);
      }
    };
    if(session) {
      try {
        if(!session.size || session.size>MAX_SESSION_BYTES) throw new Error("SESSION");
        const contents=await session.text();
        if(task!==worker) return;
        if(!files.length) {
          const need=inspectSession(contents);
          files=reopenSample(need);
          demo=true;
        }
        restored=await restoreSession(contents,files);
        if(task!==worker) return;
        if(restored.files[0]!==files[0]) throw new Error("SESSION_FILES");
        files=restored.files;
        worker.postMessage({edit:restored.edit,files});
      } catch(error) {
        const code=(error as Error).message;
        if(task===worker) fail((demo && code==="SESSION_FILES")?"SESSION_SAMPLE":code,session.name);
      }
    } else worker.postMessage(portrait ? {files,portrait} : files);
  } catch {fail("BROWSER");}
}

function example() { void run(sampleMedia(),true); }
button("demo").onclick=example;
button("cancel").onclick=finish;
button("open").onclick=()=>{pause();video("result").pause();dialog("files").showModal();};
function updateRequired() {
  const project=!!input("session").files?.length;
  input("fromPortrait").disabled=project;
  show("removeSession",project);
  const demo=hasSample() && project && !input("finished").files?.length && !input("takes").files?.length;
  input("finished").required=input("takes").required=!demo;
}
button("removeSession").onclick=()=>{
  input("session").value="";
  updateRequired();
  input("session").focus();
};
for(const id of ["session","finished","takes"]) input(id).onchange=updateRequired;
el("pick").onsubmit=e=>{
  e.preventDefault();
  const reference=input("finished").files?.[0], takes=input("takes").files;
  const session=input("session").files?.[0];
  if(reference && takes?.length) void run([reference,...takes],false,session);
  else if(hasSample() && session && !reference && !takes?.length) void run([],true,session);
};
for(const [id,target] of [["guide","help"],["credits","licenses"]]) {
  button(id).onclick=()=>{pause();video("result").pause();dialog(target).showModal();};
}
for(const close of document.querySelectorAll<HTMLButtonElement>(".close"))
  close.onclick=()=>close.closest("dialog")?.close();
function translate(toggle=false) {
  translateLabels(toggle);
  if(FIELD) el<HTMLAnchorElement>("alternate").href="https://spikeyang1030-maker.github.io/spliceback/cut/";
  write("alternate",FIELD?t("Road trip demo ↗","动画示例 ↗"):t("Real footage · 15 MB ↗","实拍示例 · 15 MB ↗"));
  if(FIELD) write("tagline",t("Finding the camera shots in a 360p edit…","正在从 360p 成片找回实拍镜头…"));
  document.title=t("Lost the video project? Change the cut. · SpliceBack","工程丢了，镜头还能加长吗？ · SpliceBack");
  show("demo",hasSample());
  show("alternate",hasSample());
  show("soundDemo",hasSample() && !SOUND_DEMO);
  if (!hasSample()) {
    write("sessionLabel",t("Optional saved project (.spliceback.json)", "可选 · 加载已保存的进度 (.spliceback.json)"));
    write("helpTitle",t("Trim a shot","修剪镜头"));
    write("helpIntro",t("Choose a shot and move its start earlier to include frames from the original recording.",
      "选择一个镜头，把起点向前拖，就可以把原片中被剪掉的画面加回来。"));
  }
  if(SOUND_DEMO) {
    document.title=t("Bring back a missing sound · SpliceBack","把剪掉的声音找回来 · SpliceBack");
    write("headline",t("Can you hear the van?","能听到小车的喇叭声吗？"));
  }
  showProblem();
  if(loaded) draw();
}
button("lang").onclick=()=>translate(true);
function load(project:Project,position?:number) {
  activate(project,"cut");
  if(loaded!==project || original!==project.edit || changes!==project.trims) invalidate();
  // Reset only on replacement. Switching panes keeps pending file choices.
  if(loaded!==project) {
    problem=undefined;
    el<HTMLFormElement>("pick").reset();
    input("fromPortrait").checked=!!project.edit.portrait;
    updateRequired();
  }
  loaded=project;
  sample=project.sample;
  original=project.edit;
  sources=project.files.slice(1);
  changes=project.trims??=original.segments.map(()=>({before:0,after:0}));
  checkTakes(original,sources,()=>localWorker(WORKER_SOURCE));
  finish();
  mount(project.stills,position);
  showProblem();
}
onCutReady(()=>{
  clearSound();
  invalidate();
  release();
  loaded=problem=undefined;
  sources=[];
  changes=[];
  strip.replaceChildren();
  el<HTMLFormElement>("pick").reset();
  updateRequired();
});

export function startCut() {
  translate();
  if (hasSample()) example();
  else { finish(); button("open").click(); }
}
export function enterCut(project:Project) {
  load(project,project.frame);
  translate();
  if (changes[index].after > 0 && project.frame === original.segments[index].end-1) draw("out");
  video("picture").focus({preventScroll:true});
}
