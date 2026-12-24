import { whenPresented } from "./presented.ts";

// Standalone entry point for the exported file. The markup is constant.
// Only the numeric timing table and the initial language vary by export.
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const button = (id: string) => el<HTMLButtonElement>(id);
const timing: { offsets: number[]; cuts: number[]; fps: number; zh: boolean } =
  JSON.parse(el("timing").textContent!);
const { offsets, cuts, fps } = timing;
const last = offsets.length - 1;
let zh = location.hash === "#zh" || (location.hash !== "#en" && timing.zh);
const t = (en: string, cn: string) => zh ? cn : en;

el("app").innerHTML = `
  <header>
    <h1><svg viewBox="0 0 32 22" aria-hidden="true"><rect x="1" y="2" width="30" height="18" rx="2"/>
      <rect x="8" y="2" width="10" height="18" fill="currentColor"/></svg><span id="title"></span></h1>
    <nav id="shots">
      <button id="prevCut"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg></button>
      <span id="shot"></span>
      <button id="nextCut"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></button>
    </nav>
    <button id="language"></button>
  </header>
  <div id="screen">
    <canvas id="picture" width="640" height="360" role="img"></canvas>
    <div id="guide" hidden></div>
    <span id="status" role="status"></span>
  </div>
  <div id="compare">
    <button id="portrait"><i></i>9:16</button>
    <input id="amount" type="range" min="0" max="100" value="58">
    <button id="wide">16:9<i></i></button>
  </div>
  <div id="controls">
    <button id="play"><svg viewBox="0 0 24 24" aria-hidden="true"><path/></svg></button>
    <div id="timeline">
      <span id="position"></span>
      <div id="track">
        <input id="seek" type="range" min="0" value="0">
        <div id="marks" aria-hidden="true"></div>
      </div>
      <span id="duration"></span>
    </div>
    <div id="frames">
      <button id="prevFrame"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5v14m14-14L9 12l10 7Z"/></svg></button>
      <span id="counter"></span>
      <button id="nextFrame"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 5v14M5 5l10 7-10 7Z"/></svg></button>
    </div>
  </div>`;

const film = el<HTMLVideoElement>("film");
const picture = el<HTMLCanvasElement>("picture");
const display = picture.getContext("2d", {alpha:false})!;
const buffer = document.createElement("canvas");
buffer.width = 842;
buffer.height = 360;
const packed = buffer.getContext("2d", {alpha:false})!;
const play = button("play");
const amount = el<HTMLInputElement>("amount");
const seek = el<HTMLInputElement>("seek");
seek.max = String(last);
el("shots").hidden = cuts.length < 2;

// Keep dense edits legible and bound the number of timeline ticks.
let previous = 0;
for (const start of cuts) {
  if (start - previous < last / 80 || start === last) continue;
  const mark = document.createElement("i");
  mark.style.left = 100 * start / last + "%";
  el("marks").append(mark);
  previous = start;
}

let frame = 0, shot = 0;
let pending: number | null = null;
let state: "loading" | "ready" | "blocked" | "error" = "loading";
const pad = (n: number) => String(n).padStart(2, "0");
const clock = (seconds: number) => Math.floor(seconds / 60) + ":" + pad(Math.floor(seconds % 60));
el("duration").textContent = clock(Math.max(1, Math.round(offsets.length / fps)));

function label(node: HTMLElement, name: string, shortcut = "") {
  node.setAttribute("aria-label", name);
  node.title = shortcut ? name + " (" + shortcut + ")" : name;
}

function transport() {
  const paused = film.paused || film.ended;
  label(play, paused ? t("Play", "播放") : t("Pause", "暂停"), t("Space", "空格"));
  play.querySelector("path")!.setAttribute("d", paused ? "M6 3v18l14-9Z" : "M5 4h5v16H5zM14 4h5v16h-5z");
  play.disabled = state === "error";
  const message = el("status");
  message.hidden = state === "ready";
  message.textContent = state === "error" ? t("Cannot decode this video.", "视频无法解码。") :
    state === "loading" ? t("Loading…", "加载中…") :
    state === "blocked" ? t("Tap play to start", "点按播放") : "";
}

function readout() {
  el("shot").textContent = t("Shot ", "镜头 ") + pad(shot + 1) + " / " + pad(cuts.length);
  const number = t("Frame ", "帧 ") + frame;
  el("counter").textContent = number;
  el("position").textContent = clock(Math.floor(frame / fps));
  seek.setAttribute("aria-valuetext", number + " / " + last);
  seek.disabled = state === "loading" || state === "error" || last === 0;
  button("prevFrame").disabled = seek.disabled || frame === 0;
  button("nextFrame").disabled = seek.disabled || frame === last;
  button("prevCut").disabled = seek.disabled || shot === 0;
  button("nextCut").disabled = seek.disabled || shot === cuts.length - 1;
}

function translate() {
  document.documentElement.lang = t("en", "zh-CN");
  document.title = el("title").textContent = t("Outside the crop", "竖横对照");
  el("language").textContent = t("中文", "EN");
  label(el("language"), t("中文", "English"));
  label(el("shots"), t("Shots", "镜头"));
  label(el("prevCut"), t("Previous shot", "上一镜头"), "↑");
  label(el("nextCut"), t("Next shot", "下一镜头"), "↓");
  label(el("prevFrame"), t("Previous frame", "上一帧"), "←");
  label(el("nextFrame"), t("Next frame", "下一帧"), "→");
  label(el("portrait"), t("Vertical edit", "竖屏成片"));
  label(el("wide"), t("Full shot", "横屏原片"));
  label(amount, t("Reveal the full shot", "展开横屏画面"));
  label(seek, t("Frame", "成片帧号"));
  picture.setAttribute("aria-label", t("Drag to reveal the full shot", "左右拖动展开横屏画面"));
  readout();
  transport();
}
el("language").addEventListener("click", () => { zh = !zh; translate(); });

// Cache both panels together. Slider changes can repaint the last displayed
// frame even if the decoder has advanced or is in the middle of a seek.
function paint() {
  const part = amount.valueAsNumber / 100;
  amount.style.setProperty("--pos", amount.value + "%");
  button("portrait").setAttribute("aria-pressed", String(!part));
  button("wide").setAttribute("aria-pressed", String(part === 1));
  if (picture.dataset.frame === undefined) return;
  const left = offsets[frame];
  display.fillStyle = "#101316";
  display.fillRect(0, 0, 640, 360);
  display.globalAlpha = part;
  display.drawImage(buffer, 0, 0, 640, 360, 0, 0, 640, 360);
  display.globalAlpha = 1;
  if (part < 1) display.drawImage(buffer, 640, 0, 202, 360, left, 0, 202, 360);
  el("guide").style.left = 100 * left / 640 + "%";
  el("guide").hidden = part === 1;
}

function expand(n: number) {
  amount.valueAsNumber = Math.round(n);
  paint();
}
amount.addEventListener("input", paint);
button("portrait").addEventListener("click", () => expand(0));
button("wide").addEventListener("click", () => expand(100));

function drag(e: PointerEvent) {
  const bounds = picture.getBoundingClientRect();
  expand(100 * (e.clientX - bounds.left) / bounds.width);
}
picture.addEventListener("pointerdown", e => {
  if (e.isPrimary && e.button === 0) {
    picture.setPointerCapture(e.pointerId);
    if (e.pointerType === "mouse") drag(e);
  }
});
for (const event of ["pointermove", "pointerup"] as const) {
  picture.addEventListener(event, e => {
    if (picture.hasPointerCapture(e.pointerId) && e.isPrimary) drag(e);
  });
}

function shotAt(n: number) {
  let i = shot;
  while (i > 0 && n < cuts[i]) i--;
  while (n >= cuts[i + 1]) i++;
  return i;
}

function show(n: number) {
  if (film.seeking || film.readyState < 2 || film.error) return;
  packed.drawImage(film, 0, 0);
  frame = Math.max(0, Math.min(last, n));
  shot = shotAt(frame);
  picture.dataset.frame = String(frame);
  seek.valueAsNumber = frame;
  seek.style.setProperty("--pos", 100 * frame / Math.max(1, last) + "%");
  if (state !== "ready") { state = "ready"; transport(); }
  readout();
  paint();
}

let cancelStill: (()=>void) | undefined;
function seekTo(n: number) {
  cancelStill?.();
  pending = Math.max(0, Math.min(last, n));
  // Seek inside the frame, away from timescale rounding at either boundary.
  film.currentTime = (pending + 0.35) / fps;
}

function jump(n: number) {
  if (seek.disabled) return;
  film.pause();
  seekTo(n);
}
function switchShot(direction: number) {
  // Repeated key presses can arrive before the preceding seek finishes.
  const i = shotAt(pending ?? frame);
  if (cuts[i + direction] !== undefined) jump(cuts[i + direction]);
}
seek.addEventListener("input", () => jump(seek.valueAsNumber));
button("prevFrame").addEventListener("click", () => jump((pending ?? frame) - 1));
button("nextFrame").addEventListener("click", () => jump((pending ?? frame) + 1));
button("prevCut").addEventListener("click", () => switchShot(-1));
button("nextCut").addEventListener("click", () => switchShot(1));

function failed() {
  state = "error";
  film.pause();
  transport();
  readout();
}

function settled() {
  if (film.seeking || film.readyState < 2 || film.error) return;
  if (film.videoWidth !== 842 || film.videoHeight !== 360) return failed();
  // A paused seek has an exact target even on browsers that round currentTime.
  const n = pending ?? Math.floor(film.currentTime * fps);
  cancelStill?.();
  if (film.paused && pending !== null) {
    cancelStill = whenPresented(film,n,fps,()=>{
      pending = null;
      show(n);
    });
    return;
  }
  pending = null;
  if (film.paused || !videoFrames || picture.dataset.frame === undefined) show(n);
}

// Presentation timestamps identify the decoded frame even at fractional
// rates and when the browser drops frames. Only older browsers use the clock.
let callback = 0;
const videoFrames = typeof film.requestVideoFrameCallback === "function";
function follow() {
  if (film.paused || film.ended) return;
  if (videoFrames) {
    callback = film.requestVideoFrameCallback((_, meta) => {
      if (!film.paused && pending === null) show(Math.round(meta.mediaTime * fps));
      follow();
    });
  } else {
    callback = requestAnimationFrame(() => {
      const n = Math.floor(film.currentTime * fps);
      if (!film.paused && pending === null && n !== frame) show(n);
      follow();
    });
  }
}

function syncPlayback() {
  if (!film.paused) {
    cancelStill?.();
    if (!film.seeking) pending = null;
  }
  if (videoFrames) film.cancelVideoFrameCallback(callback);
  else cancelAnimationFrame(callback);
  transport();
  follow();
}

async function toggle() {
  if (play.disabled) return;
  if (!film.paused) {
    // Freeze exactly the frame the viewer saw, including its crop position.
    film.pause();
    if (pending === null && film.readyState >= 2) seekTo(frame);
    return;
  }
  if (film.ended || (pending ?? frame) === last) seekTo(0);
  try {
    await film.play();
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return;
    state = film.error ? "error" : "blocked";
    transport();
  }
}

film.addEventListener("loadeddata", settled);
film.addEventListener("seeked", settled);
film.addEventListener("play", syncPlayback);
film.addEventListener("pause", syncPlayback);
film.addEventListener("ended", () => { if (film.ended) show(last); });
film.addEventListener("error", failed);
play.addEventListener("click", toggle);
document.addEventListener("visibilitychange", () => { if (document.hidden) film.pause(); });
document.addEventListener("keydown", e => {
  if (e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return;
  if (e.key === " ") {
    if (e.target instanceof HTMLButtonElement) return;
    e.preventDefault();
    if (!e.repeat) void toggle();
    return;
  }
  if (e.target === amount || seek.disabled) return;
  const current = pending ?? frame;
  switch (e.key) {
    case "ArrowLeft": jump(current - 1); break;
    case "ArrowRight": jump(current + 1); break;
    case "ArrowUp": switchShot(-1); break;
    case "ArrowDown": switchShot(1); break;
    case "Home": jump(0); break;
    case "End": jump(last); break;
    default: return;
  }
  e.preventDefault();
});

translate();
paint();
if (film.error) failed();
else settled();
