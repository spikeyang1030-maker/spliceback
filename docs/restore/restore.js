// frames.js supplies the shot list as a classic script so file: works offline.
const $ = id => document.getElementById(id);
const screenView = $("screen"), wipe = $("wipe"), map = $("map");
const [leftBadge, rightBadge] = document.querySelectorAll(".badge");
let chinese = navigator.language.startsWith("zh");
const t = (en, zh) => chinese ? zh : en;
const shotFromURL = () => shots.find(item => item.id === location.hash.slice(1)) || shots[0];
let active, copyTimer, request = 0;

function divide() {
  const percent = wipe.valueAsNumber;
  screenView.style.setProperty("--split", percent + "%");
  const left = screenView.clientWidth * percent / 100;
  // Keep labels legible and out of the opposite half, even at the endpoints.
  leftBadge.style.visibility = left < leftBadge.offsetWidth + 18 ? "hidden" : "";
  rightBadge.style.visibility = screenView.clientWidth - left < rightBadge.offsetWidth + 18 ? "hidden" : "";
  wipe.setAttribute("aria-valuetext", t(
    `Finished edit ${percent}%, new render ${100 - percent}%`,
    `低清成片 ${percent}%，重新渲染 ${100 - percent}%`
  ));
}

// Both layers share the same integer crop, with no interpolation in pixel mode.
let centerX = 0.5, centerY = 0.5;
const bound = (n, min, max) => Math.min(max, Math.max(min, n));
function pan(x = centerX, y = centerY) {
  if ($("pan").hidden) return;
  const w = screenView.clientWidth, h = screenView.clientHeight;
  const width = $("render").width, height = $("render").height;
  const left = bound(Math.round(width * x - w / 2), 0, width - w);
  const top = bound(Math.round(height * y - h / 2), 0, height - h);
  centerX = (left + w / 2) / width;
  centerY = (top + h / 2) / height;
  screenView.style.setProperty("--left", -left + "px");
  screenView.style.setProperty("--top", -top + "px");
  const crop = $("crop").style;
  crop.width = w / width * 100 + "%";
  crop.height = h / height * 100 + "%";
  crop.left = left / width * 100 + "%";
  crop.top = top / height * 100 + "%";
}
function point(event) {
  const rect = map.getBoundingClientRect();
  pan((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
}
map.onpointerdown = event => {
  if (!event.isPrimary || event.button !== 0) return;
  map.setPointerCapture(event.pointerId);
  point(event);
};
map.onpointermove = event => {
  if (map.hasPointerCapture(event.pointerId)) point(event);
};
map.onkeydown = event => {
  const delta = {ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowUp: [0,-1], ArrowDown: [0,1]}[event.key];
  if (!delta) return;
  event.preventDefault();
  pan(centerX + delta[0] / 24, centerY + delta[1] / 24);
};
map.onclick = event => { if (event.detail === 0) pan(0.5, 0.5); };
$("zoom").onclick = () => {
  const zoomed = screenView.classList.toggle("pixels");
  $("zoom").setAttribute("aria-pressed", String(zoomed));
  $("pan").hidden = !zoomed;
  pan();
};
wipe.oninput = divide;
new ResizeObserver(() => { divide(); pan(); }).observe(screenView);

const pad = n => String(n).padStart(2, "0");
function timecode(frame) {
  return [Math.floor(frame / 1440), Math.floor(frame / 24) % 60, frame % 24].map(pad).join(":");
}
function caption() {
  const {id, en, zh, creator, referenceFrame, sourceFrame} = active;
  $("frames").textContent = t(
    `Edit frame ${referenceFrame} → ${id}.mp4 · frame ${sourceFrame}`,
    `成片第 ${referenceFrame} 帧 → ${id}.mp4 第 ${sourceFrame} 帧`
  );
  $("credit").textContent = t(en, zh) + " · " + creator + " ↗";
  $("proxy").alt = t(en + ", finished edit at 640×360", zh + "，640×360 低清成片");
  $("render").alt = t(en + ", new render at 1280×720", zh + "，用原素材重新渲染的 1280×720 画面");
  clearTimeout(copyTimer);
  $("share").querySelector("span").textContent = t("Copy shot link", "复制画面链接");
  $("link").hidden = true;
}
function translate() {
  document.documentElement.lang = t("en", "zh-CN");
  document.title = t("Same frame. More detail. · SpliceBack", "同一帧，更多细节。 · SpliceBack");
  $("language").textContent = t("中文", "EN");
  $("viewer").setAttribute("aria-label", t("Frame comparison", "实拍画面对比"));
  $("shots").setAttribute("aria-label", t("Choose a shot", "切换镜头"));
  $("link").setAttribute("aria-label", t("Shot link", "画面链接"));
  wipe.setAttribute("aria-label", t("Divider position", "分界线位置"));
  map.setAttribute("aria-label", t("Pan with arrow keys. Enter to center.", "方向键平移，回车键居中。"));
  for (const node of document.querySelectorAll("[data-zh]")) {
    node.dataset.en ??= node.textContent;
    node.textContent = t(node.dataset.en, node.dataset.zh);
  }
  caption();
  divide();
}
function select(shot) {
  const current = ++request;
  active = shot;
  const {id, page} = shot;
  $("credit").href = page;
  $("original").href = id + "-proxy.png";
  $("output").href = id + "-render.png";
  $("problem").hidden = true;
  // Don't show two unrelated frames while the larger PNG is loading.
  screenView.setAttribute("aria-busy", "true");
  $("proxy").src = $("overview").src = $("original").href;
  $("render").src = $("output").href;
  Promise.all([$("proxy").decode(), $("render").decode()]).catch(() => {
    if (current === request) $("problem").hidden = false;
  }).finally(() => {
    if (current === request) screenView.setAttribute("aria-busy", "false");
  });
  for (const button of $("shots").children) {
    button.setAttribute("aria-pressed", String(button.dataset.id === id));
  }
  caption();
  pan(0.5, 0.5);
  wipe.value = "50";
  divide();
}
for (const shot of shots) {
  const button = document.createElement("button");
  button.dataset.id = shot.id;
  const thumbnail = new Image();
  thumbnail.alt = "";
  thumbnail.src = shot.id + "-proxy.png";
  const label = document.createElement("span"), name = document.createElement("span");
  name.textContent = shot.en;
  name.dataset.zh = shot.zh;
  const time = document.createElement("small");
  time.textContent = timecode(shot.referenceFrame);
  label.append(name, time);
  button.append(thumbnail, label);
  button.onclick = () => {
    if (location.hash !== "#" + shot.id) location.hash = shot.id;
    select(shot);
  };
  $("shots").append(button);
}
window.onhashchange = () => { if (active !== shotFromURL()) select(shotFromURL()); };
$("language").onclick = () => { chinese = !chinese; translate(); };
$("share").onclick = async () => {
  const shot = active;
  const url = new URL(location.protocol === "file:" ? document.querySelector('[property="og:url"]').content : location.href);
  url.hash = shot.id;
  try {
    await navigator.clipboard.writeText(url.href);
    if (active !== shot) return;
    const label = $("share").querySelector("span");
    label.textContent = t("Link copied", "链接已复制");
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => { label.textContent = t("Copy shot link", "复制画面链接"); }, 2000);
  } catch {
    if (active !== shot) return;
    $("link").value = url.href;
    $("link").hidden = false;
    $("link").focus();
    $("link").select();
  }
};
if (location.protocol === "file:") {
  for (const link of document.querySelectorAll('a[href="../"]')) {
    link.href = location.pathname.endsWith("/docs/restore/index.html") ? "../../dist/SpliceBack.html" : "../SpliceBack.html";
  }
}
select(shotFromURL());
translate();
