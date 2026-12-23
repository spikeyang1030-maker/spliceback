// View-only comparison of two MLT renders. Playback never touches user media.
const $ = id => document.getElementById(id);
// Keep the same media element for both parts of a user-initiated comparison.
const active = document.querySelector("video");
const fps = 24, lastCut = 184, extra = 48;
const shots = ["mesa", "alpine", "mesa", "alpine", "moonrise"];
let plus = false, comparing = false, chinese = navigator.language.startsWith("zh"), request = 0;
const t = (en, zh) => chinese ? zh : en;
const pad = n => String(n).padStart(2, "0");

function update() {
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
function controls() {
  $("original").setAttribute("aria-pressed", String(!plus));
  $("longer").setAttribute("aria-pressed", String(plus));
  $("addition").hidden = !plus;
  $("wave").toggleAttribute("hidden", comparing);
  $("stop").toggleAttribute("hidden", !comparing);
  $("compareLabel").textContent = comparing
    ? t("Stop", "停止对比") + (plus ? " · 2 / 2" : " · 1 / 2")
    : t("Compare with sound", "开声对比两版");
  $("speaker").setAttribute("d", active.muted ? "M16 9l6 6m0-6-6 6" : "M16 8q4 4 0 8M19 5q7 7 0 14");
  $("sound").setAttribute("aria-pressed", String(!active.muted));
  $("sound").setAttribute("aria-label", t("Sound", "声音"));
  $("soundLabel").textContent = active.muted ? t("Muted", "已静音") : t("Sound on", "已开声");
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
  controls();
  update();
}
function play() {
  $("problem").hidden = true;
  active.play().catch(error => {
    if (error.name !== "AbortError") playbackError();
  });
}
function playbackError() {
  $("problem").hidden = false;
  comparing = false;
  controls();
  update();
}
function fromCut(longer, sequence = false) {
  active.pause();
  comparing = sequence;
  if (plus !== longer || active.error) {
    plus = longer;
    active.src = plus ? "extended.mp4" : "cut.mp4";
    active.load();
  }
  active.currentTime = (lastCut - fps) / fps;
  controls();
  update();
  play();
}
function tick() {
  update();
  if (!active.paused) request = requestAnimationFrame(tick);
}
active.addEventListener("play", () => {
  cancelAnimationFrame(request);
  tick();
});
for (const name of ["pause", "seeked", "loadedmetadata"]) active.addEventListener(name, update);
active.addEventListener("volumechange", controls);
active.addEventListener("error", playbackError);
active.addEventListener("ended", () => {
  if (!active.ended) return;
  if (comparing && !plus) return fromCut(true, true);
  comparing = false;
  controls();
  update();
});
function stopPlayback() {
  active.pause();
  comparing = false;
  controls();
}
document.addEventListener("visibilitychange", () => { if (document.hidden) stopPlayback(); });
$("compare").onclick = () => {
  if (comparing) return stopPlayback();
  active.muted = false;
  fromCut(false, true);
};
$("sound").onclick = () => { active.muted = !active.muted; };
$("longer").onclick = () => fromCut(true);
$("original").onclick = () => fromCut(false);
$("play").onclick = $("screen").onclick = () => active.paused ? play() : active.pause();
$("seek").onpointerdown = stopPlayback;
$("seek").oninput = () => {
  const frame = Number($("seek").value);
  stopPlayback();
  active.currentTime = (frame + 0.5) / fps;
  update();
};
$("language").onclick = () => { chinese = !chinese; translate(); };
active.currentTime = (lastCut + 0.5) / fps;
translate();
if (active.error) playbackError();
