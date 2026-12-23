import type { Clip } from "../core/types.ts";
import { button, input, range, show, t, video, write } from "./view.ts";

// The deck is a window into one source, independent of the finished movie.
// Use half-open intervals throughout. Rest on frame centres when scrubbing.
const deck=video("picture");
let clip:Clip, file:File|undefined, start=0, stop=0, oldStart=0, oldStop=0;
let current=0, handle=0;
const seconds=(n:number)=> (n/clip.fps).toFixed(2);

function paint(frame:number) {
  current=Math.max(start,Math.min(stop-1,frame));
  range("scrub",current-start,stop-start-1);
  const recovered=current<oldStart || current>=oldStop;
  show("reveal",recovered);
  write("time",seconds(current-start)+" / "+seconds(stop-start)+" s");
  write("position",t("Source ","原片 ")+seconds(current)+" s");
  write("play",deck.paused?t("▶ Play shot","▶ 播放"):t("Ⅱ Pause","Ⅱ 暂停"));
}

export function pause() {
  cancelAnimationFrame(handle);
  deck.pause();
  if(file) paint(current);
}

export function release() {
  pause();
  if(deck.src) URL.revokeObjectURL(deck.src);
  file=undefined;
  deck.removeAttribute("src");
  deck.load();
}

function seek(frame:number) {
  pause();
  paint(frame);
  deck.currentTime=(current+.5)/clip.fps;
}

function tick() {
  if(deck.paused) return;
  const position=Math.floor(deck.currentTime*clip.fps+.00001);
  // Stop as the last included frame starts. Waiting for the exclusive
  // out point can let the compositor display a frame from the next shot.
  if(position>=stop-1) {seek(stop-1);return;}
  if(position!==current) paint(position);
  handle=requestAnimationFrame(tick);
}

async function toggle() {
  if(!deck.paused){seek(current);return;}
  video("result").pause();
  if(stop===start+1) {seek(start);return;}
  if(current===stop-1) seek(start);
  try {await deck.play();}
  catch(cause) {
    if((cause as Error).name!=="AbortError") write("guidepost",t("Cannot play the source here.","当前浏览器无法播放原片。"));
    return;
  }
  if(!deck.paused){paint(current);cancelAnimationFrame(handle);tick();}
}

export function shot(source:Clip,media:File,a:number,b:number,first:number,last:number,edge:"in"|"out"="in") {
  pause();
  clip=source;
  if(media!==file) {
    if(deck.src) URL.revokeObjectURL(deck.src);
    deck.src=URL.createObjectURL(media);
    file=media;
  }
  start=a;stop=b;oldStart=first;oldStop=last;
  input("scrub").setAttribute("aria-label",t("Shot position","镜头位置"));
  seek(edge==="in"?start:stop-1);
}

export function playShot() {seek(start);void toggle();}
deck.onended=()=>seek(stop-1);
document.addEventListener("visibilitychange",()=>{if(document.hidden) pause();});
window.addEventListener("beforeunload",pause);
deck.onpause=()=>{if(file && deck.paused) paint(current);};
deck.onerror=()=>write("guidepost",t("Cannot preview this take. Try H.264 MP4.","当前无法预览这份原片，建议使用 H.264 MP4。"));
button("play").onclick=toggle;
input("scrub").oninput=()=>seek(input("scrub").valueAsNumber+start);
document.addEventListener("keydown",e=>{
  if(!deck.isConnected || e.code!=="Space" || !file || document.querySelector("dialog[open]") ||
     document.getElementById("desk")!.hidden || !(e.target===document.body || e.target===deck))return;
  e.preventDefault();
  if(!e.repeat) void toggle();
});
