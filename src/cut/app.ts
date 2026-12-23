import { recut } from "../core/recut.ts";
import { MAX_SESSION_BYTES,restoreSession,saveSession } from "../core/session.ts";
import type { Adjustment } from "../core/recut.ts";
import type { Edit, Still } from "../core/types.ts";
import { button,dialog,el,explain,input,save,show,t,translateLabels,video,write } from "../view.ts";
import { invalidate,localWorker,outputInfo,project,render } from "./output.ts";
import { pause,playShot,shot } from "./preview.ts";

declare const DETECT:string;
declare const FIELD:boolean;
declare const MEDIA:{name:string;data:string}[];

let original:Edit, changes:Adjustment[], sources:File[];
let sample=false, index=0, task:Worker|undefined;
let problem:{code:string;name:string;pending?:{edit:Edit;files:File[]}}|undefined;
const strip=el("shots");
const pad=(n:number)=>String(n).padStart(2,"0");
const seconds=(n:number)=> (n/original.reference.fps).toFixed(2);
const number=(n:number)=> (n>0?"+":"")+Number(seconds(n))+"s";
const dirty=()=>changes?.some(a=>a.before||a.after);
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
    " · "+total+t(" frames"," 帧")+" · "+t("Picture only","仅画面"));
  const example=FIELD?t("From a 360p edit to 720p. Bring back two seconds of the geese crossing.",
    "从 360p 成片找回 720p 原片，看看雁群过马路的前两秒。"):
    t("Recover a cut from the original takes. Start the lighthouse shot two seconds earlier.",
    "用成片和原素材找回剪点，把灯塔镜头提前两秒。");
  write("tagline",sample?example:
    t("Choose a shot, move its edges and check every match before exporting.","选择镜头，移动起点或终点。导出前请核对每个剪点。"));
  const tile=strip.children[index] as HTMLElement;
  tile.style.flexGrow=String(end-start);
  tile.style.setProperty("--before",Math.min(100,100*Math.max(0,before)/(end-start))+"%");
  tile.style.setProperty("--after",Math.max(0,100-100*Math.max(0,after)/(end-start))+"%");
  const change=before+after;
  const badge=tile.querySelector("b")!;
  badge.hidden=!(before||after);
  badge.textContent=number(change);
  shot(source,media,start,end,first,last,edge);
  outputInfo(edit);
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

function mount(stills:Still[]) {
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
    tile.append(canvas,number,extra);
    tile.onclick=()=>select(n);
    list.append(tile);
  }
  strip.replaceChildren(list);
  const focus=original.sources.find(c=>c.name===(FIELD?"geese.mp4":"moonrise.mp4"));
  select(sample?Math.max(0,original.segments.findIndex(s=>s.match?.sourceId===focus?.id)):0);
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
window.addEventListener("beforeunload",e=>{
  if(dirty()){e.preventDefault();e.returnValue=true;}
});

function finish() {
  task?.terminate();
  task=undefined;
  show("desk",!!original);
  show("busy",false);
  button("lang").disabled=button("demo").disabled=button("open").disabled=false;
}
function showProblem() {
  show("problem",!!problem);
  if(!problem) return;
  const {code,name,pending}=problem;
  const unlinked=pending?.edit.segments.filter(s=>!s.match).length;
  write("error",[name,unlinked?t(unlinked+" regions need review before you can change the cut.",
    "还有 "+unlinked+" 段未指定原片，请先复核。"):explain(code)].filter(Boolean).join(" · "));
  show("review",!!pending);
  show("watch",!pending);
  const previous=original && (sample?t("the demo","示例"):original.reference.name);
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
    const json=await saveSession(edit,files,first);
    if(problem?.pending===pending) save("review.spliceback.json",json,"application/json");
  } catch(error) {
    if(problem?.pending===pending) write("reviewError",explain((error as Error).message));
  } finally {button("sendReview").disabled=false;}
};
function fail(code:string,name="",pending?:{edit:Edit;files:File[]}) {
  finish();
  problem={code,name,pending};
  showProblem();
}
async function run(files:File[],demo=false,session?:File) {
  if(dirty() && !confirm(t("Replace the current cut? Unsaved changes will be lost.",
    "替换当前时间线会丢失手动修改。确认替换吗？"))) return;
  dialog("files").close();
  pause();
  video("result").pause();
  button("lang").disabled=button("demo").disabled=button("open").disabled=true;
  problem=undefined;
  write("reviewError","");
  showProblem();
  show("desk",false);
  show("busy",true);
  const bar=el<HTMLProgressElement>("progress");
  bar.value=0;
  write("phase",t("Recovering shots…","正在找回剪点…"));
  try {
    const worker=task=localWorker(DETECT);
    worker.onerror=()=>{if(task===worker)fail("BROWSER");};
    worker.onmessage=({data})=>{
      if(worker!==task)return;
      if(data.type==="error") {
        fail(data.message,data.file);
      } else if(data.type==="decode") {
        bar.value=.85*(data.index+data.p)/files.length;
        write("phase",t("Reading video ","正在读取视频 ")+(data.index+1)+" / "+files.length);
      } else if(data.type==="match") {
        bar.value=.85+.15*data.p;
        write("phase",t("Looking for cuts…","正在查找剪点…"));
      } else if(data.type==="done") {
        const edit:Edit=data.edit;
        const missing=edit.segments.filter(s=>!s.match).length;
        if(missing) {
          fail("RECUT_UNMATCHED",edit.reference.name,{edit,files});
          return;
        }
        invalidate();
        sample=demo;
        original=edit;
        sources=files.slice(1);
        changes=edit.segments.map(()=>({before:0,after:0}));
        finish();
        mount(data.stills);
      }
    };
    if(session) {
      try {
        if(!session.size || session.size>MAX_SESSION_BYTES) throw new Error("SESSION");
        const restored=await restoreSession(await session.text(),files);
        if(task!==worker) return;
        if(restored.files[0]!==files[0]) throw new Error("SESSION_FILES");
        files=restored.files;
        worker.postMessage({edit:restored.edit,files});
      } catch(error) {
        if(task===worker) fail((error as Error).message,session.name);
      }
    } else worker.postMessage(files);
  } catch {fail("BROWSER");}
}

function example() {
  run(MEDIA.map(({name,data})=>new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],
    name,{type:"video/mp4"})),true);
}
button("demo").onclick=example;
button("cancel").onclick=finish;
button("open").onclick=()=>{pause();dialog("files").showModal();};
el("pick").onsubmit=e=>{
  e.preventDefault();
  const reference=input("finished").files?.[0], takes=input("takes").files;
  if(reference && takes?.length) {
    const session=input("session");
    void run([reference,...takes],false,session.files?.[0]);
    session.value="";
  }
};
for(const [id,target] of [["guide","help"],["credits","licenses"]]) {
  button(id).onclick=()=>{pause();dialog(target).showModal();};
}
for(const close of document.querySelectorAll<HTMLButtonElement>(".close"))
  close.onclick=()=>close.closest("dialog")?.close();
function translate(toggle=false) {
  translateLabels(toggle);
  if(FIELD) el<HTMLAnchorElement>("alternate").href="https://spikeyang1030-maker.github.io/spliceback/cut/";
  write("alternate",FIELD?t("Road trip demo ↗","动画示例 ↗"):t("Real footage · 15 MB ↗","实拍示例 · 15 MB ↗"));
  if(FIELD) write("tagline",t("Finding the camera shots in a 360p edit…","正在从 360p 成片找回实拍镜头…"));
  document.title=t("Lost the video project? Change the cut. · SpliceBack","工程丢了，镜头还能加长吗？ · SpliceBack");
  showProblem();
  if(original) draw();
}
button("lang").onclick=()=>translate(true);
translate();
example();
