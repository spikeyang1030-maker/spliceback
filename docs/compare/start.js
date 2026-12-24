// The example opens on the second shot. The standalone download still
// starts at the beginning of the edit and contains no site navigation.
(() => {
  const language = document.getElementById("language");
  const current = () => document.documentElement.lang === "zh-CN" ? "#zh" : "#en";
  function matchLink() {
    const requested = ["#zh","#en"].includes(location.hash) ? location.hash :
      navigator.language.startsWith("zh") ? "#zh" : "#en";
    if (requested !== current()) language.click();
  }
  language.addEventListener("click", () => {
    if (location.hash !== current()) history.replaceState(null,"",current());
  });
  window.addEventListener("hashchange", matchLink);
  matchLink();

  const film = document.getElementById("film");
  const seek = document.getElementById("seek");
  function start() {
    if (seek.disabled) return;
    seek.value = "55";
    seek.dispatchEvent(new Event("input"));
  }
  if (film.readyState >= 2) start();
  else film.addEventListener("loadeddata", start, {once:true});
})();
