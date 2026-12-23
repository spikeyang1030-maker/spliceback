const get = id => document.getElementById(id);
const movie = get("movie");
const start = get("start");
const language = get("language");
const english = new Map([...document.querySelectorAll("[data-zh]")].map(el => [el, el.textContent]));

function updateLanguage() {
  const zh = location.hash === "#zh" || (location.hash !== "#en" && navigator.language.startsWith("zh"));
  const name = zh ? "zh" : "en";
  document.documentElement.lang = zh ? "zh-CN" : "en";
  document.title = zh ? "SpliceBack · 18 秒体验" : "SpliceBack · An 18-second demo";
  for (const [element,text] of english) element.textContent = zh ? element.dataset.zh : text;
  language.textContent = zh ? "EN" : "中文";
  get("download").href = name + ".mp4";
  get("download").download = "SpliceBack-" + name + ".mp4";
  movie.pause();
  movie.poster = name + ".jpg";
  movie.src = name + ".mp4";
  movie.setAttribute("aria-label",document.title);
  movie.controls = false;
  start.classList.remove('replay');
  start.hidden = false;
}
language.onclick = () => { location.hash = document.documentElement.lang === "en" ? "zh" : "en"; };
window.addEventListener("hashchange",updateLanguage);
start.onclick = () => {
  movie.controls = true;
  start.hidden = true;
  movie.play().catch(() => { if (movie.paused) start.hidden = false; });
  movie.focus({preventScroll:true});
};
movie.onclick = () => { if (!movie.controls) start.click(); };
movie.onended = () => { start.classList.add("replay"); start.hidden = false; };
document.addEventListener("visibilitychange", () => { if (document.hidden) movie.pause(); });
updateLanguage();
