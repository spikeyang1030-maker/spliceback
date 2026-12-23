// View-only comparison of two MLT renders. Playback never touches user media.
const $ = id => document.getElementById(id);
const [cut, extended] = document.querySelectorAll("video");
const fps = 24, lastCut = 184, extra = 48;
const shots = ["mesa", "alpine", "mesa", "alpine", "moonrise"];
let active = cut, chinese = navigator.language.startsWith("zh"), request = 0;
const t = (en, zh) => chinese ? zh : en;
const pad = n => String(n).padStart(2, "0");

function update() {
  const plus = active === extended;
  const total = plus ? 288 : 240;
  const frame = Math.min(total - 1, Math.floor(active.currentTime * fps + 0.0001));
  const shot = [42, 94, 142, lastCut].filter(start => frame >= start).length;
  const paused = active.paused || active.ended;
  $("clock").textContent = pad(Math.floor(frame / fps)) + ":" + pad(frame % fps) + " / " + total / fps + "s";
  $("source").textContent = pad(shot + 1) + " · " + shots[shot] + ".mp4";
  $("extra").hidden = !plus || frame < lastCut || frame >= lastCut + extra;
  $("seek").max = String(total - 1);
  $("seek").value = String(frame);
  $("seek").setAttribute("aria-valuetext", t("Frame " + frame, "第 " + frame + " 帧"));
  const action = paused ? t("Play","播放") : t("Pause","暂停");
  for (const id of ["screen","play"]) $(id).setAttribute("aria-label", action);
  $("icon").setAttribute("d", paused ? "M6 3v18l15-9z" : "M5 3h5v18H5zM14 3h5v18h-5z");
}
function translate() {
  document.documentElement.lang = t("en","zh-CN");
  document.title = t("Bring back two seconds · SpliceBack", "把剪掉的两秒找回来 · SpliceBack");
  $("language").textContent = t("中文","EN");
  $("player").setAttribute("aria-label", t("Playback","视频对比"));
  $("seek").setAttribute("aria-label", t("Timeline","时间线"));
  for (const elem of document.querySelectorAll("[data-zh]")) {
    elem.dataset.en ??= elem.textContent;
    elem.textContent = t(elem.dataset.en, elem.dataset.zh);
  }
  update();
}
function play() {
  $("problem").hidden = true;
  const target = active;
  target.play().catch(error => {
    if (active === target && error.name !== "AbortError") $("problem").hidden = false;
  });
}
function compare(target) {
  active.pause();
  active = target;
  for (const video of [cut, extended]) video.hidden = video !== active;
  $("original").setAttribute("aria-pressed", String(active === cut));
  $("longer").setAttribute("aria-pressed", String(active === extended));
  $("addition").hidden = active === cut;
  active.currentTime = (lastCut - fps) / fps;
  update();
  play();
}
function tick() {
  update();
  if (!active.paused) request = requestAnimationFrame(tick);
}
for (const video of [cut, extended]) {
  video.addEventListener("play", () => {
    if (video !== active) return;
    cancelAnimationFrame(request);
    tick();
  });
  for (const name of ["pause", "seeked", "ended", "loadedmetadata"]) {
    video.addEventListener(name, () => { if (video === active) update(); });
  }
  video.addEventListener("error", () => { if (video === active) $("problem").hidden = false; });
}
$("longer").onclick = () => compare(extended);
$("original").onclick = () => compare(cut);
$("play").onclick = $("screen").onclick = () => active.paused ? play() : active.pause();
$("seek").onpointerdown = () => active.pause();
$("seek").oninput = () => {
  const frame = Number($("seek").value);
  active.pause();
  active.currentTime = (frame + 0.5) / fps;
  update();
};
$("language").onclick = () => { chinese = !chinese; translate(); };
cut.currentTime = (lastCut + 0.5) / fps;
translate();
if (cut.error) $("problem").hidden = false;
