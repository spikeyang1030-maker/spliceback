"use strict";
// The recovered demo session lists half-open cuts and crop positions in
// 1280x720 source pixels. This page plays its output without running a search.
const cuts = [
  {start:0,   name:"skyline.mp4", total:193, first:8,   x:94,  label:["Shanghai skyline","上海夜景"]},
  {start:55,  name:"geese.mp4", total:200,   first:52,  x:317, label:["Geese crossing","雁群过马路"]},
  {start:118, name:"station.mp4", total:300, first:9,   x:584, label:["Station","车站"]},
  {start:185, name:"skyline.mp4", total:193, first:127, x:796, label:["Skyline revisited","夜景的另一侧"]},
];
const rate = 24, last = 239;
const $ = id => document.getElementById(id);
const film = $("film"), picture = $("picture"), still = $("still");
const seek = $("seek"), amount = $("amount"), play = $("play");
const shots = [...$("shots").children];
const display = picture.getContext("2d");
const buffer = document.createElement("canvas");
buffer.width = 842;
buffer.height = 360;
const packed = buffer.getContext("2d");
const query = new URLSearchParams(location.search);
function initial(name, max, fallback) {
  const value = query.get(name);
  return /^\d{1,3}$/.test(value) && Number(value) <= max ? Number(value) : fallback;
}
let target = initial("f",last,55);
amount.value = initial("wide",100,58);
let zh = location.hash === "#zh" || (location.hash !== "#en" && navigator.language.startsWith("zh"));
let frame = 55, index = 1, available = false, playable = false;
let fault = "", slowTimer, toastTimer;
const t = (en,cn) => zh ? cn : en;

const inspector = takeInspector(t,rate,jump);
const lengthOf = i=>(cuts[i+1]?.start ?? last+1)-cuts[i].start;
function inspect(n) {
  if (!playable || film.seeking || target!==null) return;
  film.pause();
  clearShare();
  inspector.open(cuts[index],lengthOf(index),n);
}
$("explore").onclick = ()=>inspect();
let linkedSource = initial("source",299,null);

let shareId = 0;
function clearShare() {
  shareId++;
  $("copy").hidden = $("message").hidden = true;
  clearTimeout(toastTimer);
}
function status(reason) {
  play.disabled = reason === "error";
  seek.disabled = play.disabled || !playable;
  $("explore").disabled = seek.disabled || target!==null;
  for (const button of shots) button.disabled = seek.disabled;
  if (seek.disabled) seek.value = frame;
  fault = reason;
  $("status").hidden = !reason;
  $("status").querySelector("span").textContent = reason === "loading" ?
    t("Video loading. You can still compare the photo.","视频还在加载，可以先拖动对照静帧。") :
    reason === "blocked" ? t("Tap play to start the video.","请点播放启动视频。") :
    t("Video unavailable. Try the still frame or open the editor.","视频无法播放。可以对照静帧，或打开编辑器。");
  $("retry").hidden = reason !== "error";
}
function identifyPlay() {
  const paused = film.paused || film.ended;
  play.setAttribute("aria-label",paused ? t("Play","播放") : t("Pause","暂停"));
  play.querySelector("path").setAttribute("d",paused ? "M6 4v16l13-8Z" : "M5 4h5v16H5zM14 4h5v16h-5z");
}
function labels() {
  const cut = cuts[index], source = cut.first+frame-cut.start;
  $("source").textContent = cut.name;
  $("counter").textContent = t("Edit "+frame+" → Take "+source,
    "成片 "+frame+" → 原片 "+source);
  const count = lengthOf(index);
  $("interval").textContent = t("Source frames ","原片帧 ")+cut.first+"–"+(cut.first+count-1)+
    " · "+count+t(" frames"," 帧");
  const name = t(...cut.label);
  picture.setAttribute("aria-label",name+t(", vertical crop at ","，竖屏取景左边距 ")+cut.x+" px");
  $("position").textContent = "0:0"+Math.floor(frame/rate);
  seek.setAttribute("aria-valuetext",t("Frame "+frame+" of 0–239","第 "+frame+" 帧，范围 0 至 239"));
}
function translate() {
  clearShare();
  document.documentElement.lang = t("en","zh-CN");
  document.title = t("Recover a lost video edit · SpliceBack","找回剪辑时间线 · SpliceBack");
  $("language").textContent = t("中文","EN");
  for (const item of document.querySelectorAll("[data-zh]")) {
    item.dataset.en ??= item.textContent;
    item.textContent = t(item.dataset.en,item.dataset.zh);
  }
  for (const [id,en,cn] of [
    ["viewer","Video comparison","视频对照"],["portrait","Show the vertical edit","显示竖屏成片"],
    ["wide","Show the full shot","显示横屏原片"],["amount","Reveal the wide shot","展开横屏画面"],
    ["seek","Edit frame","成片帧号"],["shots","Jump to shot","跳到镜头"],
    ["share","Copy frame link","复制此帧链接"],["copy","Frame link","此帧链接"],
  ]) {
    $(id).setAttribute("aria-label",t(en,cn));
  }
  shots.forEach((button,i) => {
    button.title = (i+1)+" · "+t(...cuts[i].label);
    button.setAttribute("aria-label",button.title);
  });
  for (const id of ["keyframes","track","link","own","reframe","proof"]) $(id).hash = t("en","zh");
  inspector.language();
  identifyPlay();
  status(fault);
  labels();
}
$("language").onclick = () => {
  zh = !zh;
  location.hash = t("en","zh");
  translate();
};
window.addEventListener("hashchange",()=>{
  zh = location.hash === "#zh";
  translate();
});

function paint() {
  clearShare();
  const part = amount.valueAsNumber / 100;
  const left = Math.round(cuts[index].x/2);
  amount.style.setProperty("--pos",amount.value+"%");
  $("portrait").setAttribute("aria-pressed",String(part===0));
  $("wide").setAttribute("aria-pressed",String(part===1));
  if (!available) return;
  // Both versions come from one decoded frame. Keep the actual vertical
  // export in its original position until the wide render is fully visible.
  display.fillStyle = "#101316";
  display.fillRect(0,0,640,360);
  if (part) {
    display.globalAlpha = part;
    display.drawImage(buffer,0,0,640,360,0,0,640,360);
    display.globalAlpha = 1;
  }
  if (part < 1) display.drawImage(buffer,640,0,202,360,left,0,202,360);
  $("guide").style.left = 100*left/640+"%";
  $("guide").hidden = part === 1;
}
function show(image,n) {
  packed.drawImage(image,0,0);
  available = true;
  still.hidden = true;
  frame = n;
  index = cuts.findIndex((_,i) => i === cuts.length-1 || cuts[i+1].start > frame);
  shots.forEach((button,i) => button.setAttribute("aria-pressed",String(i===index)));
  seek.value = n;
  seek.style.setProperty("--pos",100*n/last+"%");
  labels();
  paint();
  if (image === film) picture.dataset.frame = n;
}

function expand(n) {
  amount.value = String(Math.round(n));
  paint();
}
amount.oninput = paint;
$("portrait").onclick = () => expand(0);
$("wide").onclick = () => expand(100);
let pointer;
function drag(e) {
  const bounds = picture.getBoundingClientRect();
  expand(100*(e.clientX-bounds.left)/bounds.width);
}
picture.onpointerdown = e => {
  if (!e.isPrimary || e.button !== 0) return;
  pointer = {id:e.pointerId,x:e.clientX,y:e.clientY,moving:e.pointerType==="mouse"};
  picture.setPointerCapture(e.pointerId);
  if (pointer.moving) drag(e);
};
picture.onpointermove = e => {
  if (e.pointerId !== pointer?.id) return;
  if (!pointer.moving) {
    const dx = Math.abs(e.clientX-pointer.x), dy = Math.abs(e.clientY-pointer.y);
    if (Math.max(dx,dy)<7) return;
    // A finger scrolling the page should not move the comparison slider.
    if (dy>dx) { pointer = undefined; return; }
    pointer.moving = true;
  }
  drag(e);
};
picture.onpointerup = e => {
  if (e.pointerId === pointer?.id) drag(e);
  pointer = undefined;
};
picture.onlostpointercapture = picture.onpointercancel = () => { pointer = undefined; };

let cancelStill;
function seekTo(n) {
  cancelStill?.();
  $("explore").disabled = true;
  target = n;
  if (film.readyState >= 1) film.currentTime = (target+.25)/rate;
}

// Some static file servers ignore byte ranges. A seek can then land on
// frame zero without an error. Retry this small bundled clip as a local
// Blob once, keeping the requested position until the new decoder is ready.
let restoring = false, objectUrl = "";
async function recoverSeek() {
  if (restoring) return;
  if (objectUrl || location.protocol === "file:") { failed(); return; }
  restoring = true;
  film.pause();
  status("loading");
  try {
    const response = await fetch("compare.mp4",{mode:"same-origin"});
    if (!response.ok) throw new Error("Unavailable movie");
    const blob = await response.blob();
    objectUrl = URL.createObjectURL(blob);
    film.src = objectUrl;
  } catch {
    failed();
  } finally {
    restoring = false;
  }
}
function pausedFrame(event) {
  if (film.seeking || film.readyState < 2 || film.error) return;
  const n = Math.min(last,Math.floor(film.currentTime*rate));
  if (target !== null && n !== target) {
    if (event?.type === "seeked") void recoverSeek();
    return;
  }
  cancelStill?.();
  if (!film.paused) { present(n); return; }
  // seeked can precede the new image on the video surface. Match its
  // presentation timestamp before copying it into the persistent buffer.
  // A repeated seek may have no callback. In that case allow a paint cycle,
  // as in src/presented.ts. A newer request owns the frame from then on.
  let next, callback;
  function cancel() {
    cancelAnimationFrame(next);
    if (callback !== undefined) film.cancelVideoFrameCallback(callback);
    cancelStill = undefined;
  }
  function finish() {
    if (cancelStill !== cancel) return;
    cancel();
    if (film.seeking || film.error || film.readyState < 2) return;
    if (film.paused) present(n);
    else present(Math.min(last,Math.floor(film.currentTime*rate)));
  }
  cancelStill = cancel;
  if (typeof film.requestVideoFrameCallback === "function") {
    callback = film.requestVideoFrameCallback((_,meta)=>{
      if (Math.round(meta.mediaTime*rate)===n) finish();
    });
  }
  next = requestAnimationFrame(()=>{ next = requestAnimationFrame(finish); });
}
function present(n) {
  target = null;
  clearTimeout(slowTimer);
  playable = true;
  status("");
  show(film,n);
  if (linkedSource!==null) {
    const source = linkedSource;
    linkedSource = null;
    if (query.getAll("source").length===1 && query.getAll("f").length===1 &&
        initial("f",last,null)===frame && source<cuts[index].total) inspect(source);
  }
}
function jump(n) {
  film.pause();
  seekTo(n);
}
seek.oninput = () => jump(seek.valueAsNumber);
shots.forEach((button,i) => { button.onclick = () => jump(cuts[i].start); });

let animation;
function follow() {
  if (film.paused || film.ended) return;
  if (typeof film.requestVideoFrameCallback === "function") {
    animation = film.requestVideoFrameCallback((_,meta) => {
      if (!film.paused && !film.seeking && target === null)
        show(film,Math.min(last,Math.round(meta.mediaTime*rate)));
      follow();
    });
  } else {
    animation = requestAnimationFrame(() => {
      const n = Math.min(last,Math.floor(film.currentTime*rate));
      if (!film.paused && !film.seeking && film.readyState >= 2 && frame !== n && target === null)
        show(film,n);
      follow();
    });
  }
}
function stopFollowing() {
  if ("cancelVideoFrameCallback" in film) film.cancelVideoFrameCallback(animation);
  else cancelAnimationFrame(animation);
}
function ready() {
  if (film.videoWidth !== 842 || film.videoHeight !== 360) {
    failed();
    return;
  }
  if (target !== null) seekTo(target);
}
function poster() {
  if (!playable && still.naturalWidth === 842 && still.naturalHeight === 360) show(still,55);
}
function waitForVideo() {
  clearTimeout(slowTimer);
  slowTimer = setTimeout(()=>{ if (!playable && !film.error) status("loading"); },4500);
}
function failed() {
  cancelStill?.();
  clearTimeout(slowTimer);
  stopFollowing();
  status("error");
  identifyPlay();
}
film.onloadedmetadata = ready;
film.onloadeddata = film.onseeked = pausedFrame;
film.onplay = () => { stopFollowing(); identifyPlay(); follow(); };
film.onpause = () => { stopFollowing(); identifyPlay(); };
film.onended = () => { identifyPlay(); pausedFrame(); };
film.onerror = failed;
still.onload = poster;
$("retry").onclick = () => {
  cancelStill?.();
  if (objectUrl) {
    URL.revokeObjectURL(objectUrl);
    objectUrl = "";
    film.src = "compare.mp4";
  }
  if (target === null) target = frame;
  playable = false;
  status("loading");
  waitForVideo();
  film.load();
};
play.onclick = async () => {
  if (!film.paused) { film.pause(); return; }
  if (film.ended || (target ?? frame) === last) seekTo(0);
  try {
    await film.play();
    if (!film.error) status("");
  } catch (e) {
    if (e.name !== "AbortError") status(film.error?"error":"blocked");
  }
};
document.addEventListener("visibilitychange",()=>{ if (document.hidden) film.pause(); });

$("share").onclick = async () => {
  film.pause();
  // Only include the comparison state. A downloaded copy never shares a local path.
  const url = new URL("https://spikeyang1030-maker.github.io/spliceback/reveal/");
  url.hash = t("en","zh");
  url.searchParams.set("f",frame);
  url.searchParams.set("wide",amount.value);
  clearShare();
  const id = shareId;
  const fallback = $("copy"), message = $("message");
  try {
    await navigator.clipboard.writeText(url.href);
    if (id !== shareId) return;
    message.textContent = t("Frame link copied","已复制此帧链接");
  } catch {
    if (id !== shareId) return;
    message.textContent = t("Copy the link below","请复制下面的链接");
    fallback.value = url.href;
    fallback.hidden = false;
    fallback.focus();
    fallback.select();
  }
  message.hidden = false;
  if (fallback.hidden) toastTimer = setTimeout(()=>{message.hidden = true;},2400);
};

translate();
paint();
poster();
if (film.error) failed();
else {
  waitForVideo();
  if (film.readyState >= 1) ready();
}
