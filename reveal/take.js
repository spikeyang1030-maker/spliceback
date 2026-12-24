"use strict";

// This player uses an original recording only when the visitor opens a
// shot. The slider works in source frames. The project uses [first,end).
function takeInspector(t, rate, jump) {
  const byId = id=>document.getElementById(id);
  const panel = byId("takePanel"), video = byId("original"), seek = byId("takeSeek");
  const next = byId("takeNext"), prev = byId("takePrev"), play = byId("takePlay");
  const link = byId("extend"), locate = byId("locate"), copy = byId("copyTake");
  const message = byId("takeMessage"), fallback = byId("takeLink");
  const loading = byId("takeLoading");
  let current, end, frame, ready, controller, url, animation, version = 0;

  function clearLink() {
    version++;
    message.hidden = fallback.hidden = true;
  }
  function update() {
    clearLink();
    const {first,start,total} = current;
    const before = Math.max(0,first-frame);
    const after = Math.max(0,frame-end+1);
    const disabled = !ready || video.seeking || !video.paused;
    seek.value = frame;
    seek.disabled = play.disabled = byId("head").disabled = byId("tail").disabled = !ready;
    play.textContent = video.paused ? t("▶ Play","▶ 播放") : t("Ⅱ Pause","Ⅱ 暂停");
    prev.disabled = !ready || frame<=0;
    next.disabled = !ready || frame>=total-1;
    const pos = t("Source frame ","原片帧 ")+frame;
    byId("takeFrame").textContent = pos;
    seek.setAttribute("aria-valuetext",pos);
    byId("part").textContent = before ? t(before+" before cut","入点前 "+before+" 帧") :
      after ? t(after+" after cut","出点后 "+after+" 帧") :
      t("Edit frame ","成片帧 ")+(start+frame-first);
    copy.disabled = disabled;
    byId("waitAction").hidden = !disabled;
    byId("waitAction").textContent = video.paused ? "" : t("Pause to choose a frame","暂停后选择这一帧");
    locate.hidden = disabled || !!(before || after);
    link.hidden = disabled || !before && !after;
    link.removeAttribute("href");
    if (!link.hidden) {
      const add = before || after;
      link.textContent = before ?
        t("Add "+add+" frames at the start →","在开头加回 "+add+" 帧 →") :
        t("Add "+add+" frames at the end →","在结尾加回 "+add+" 帧 →");
      link.href = "https://spikeyang1030-maker.github.io/spliceback/wide/?extend="+start+"-"+frame+t("#en","#zh");
    }
  }
  function language() {
    if (!panel.open) return;
    byId("takeTitle").textContent = current.name;
    byId("takeHint").textContent = t("Green marks frames "+current.first+"–"+(end-1)+
      " used in this shot. Pause outside it to extend the cut.",
      "绿色标出本段用到的原片帧 "+current.first+"–"+(end-1)+"。停在绿色范围外，就能加长镜头。");
    for (const [el,en,cn] of [[seek,"Source frame","原片帧号"],[prev,"Previous frame","上一帧"],
        [next,"Next frame","下一帧"],[byId("head"),"Up to two seconds before the shot","镜头开始前最多两秒"],
        [byId("tail"),"Up to two seconds after the shot","镜头结束后最多两秒"],
        [fallback,"Source frame link","原片帧链接"]]) {
      el.setAttribute("aria-label",t(en,cn));
    }
    update();
  }
  function fail() {
    if (!panel.open) return;
    ready = false;
    video.pause();
    loading.textContent = t("Could not open the original. Go back and try again.","原片加载失败，请返回后重试。");
    loading.hidden = false;
    update();
  }
  function select(n) {
    video.pause();
    frame = Math.max(0,Math.min(current.total-1,n));
    video.currentTime = (frame+.35)/rate;
    update();
  }
  const earlier = ()=>Math.max(0,current.first-2*rate);
  byId("head").onclick = ()=>select(earlier());
  byId("tail").onclick = ()=>select(end-1+2*rate);
  seek.oninput = ()=>select(seek.valueAsNumber);
  prev.onclick = ()=>select(frame-1);
  next.onclick = ()=>select(frame+1);
  locate.onclick = ()=>{
    if (locate.hidden) return;
    panel.close();
    jump(current.start+frame-current.first);
  };
  function playing() {
    if (video.paused || !panel.open || !ready) return;
    const n = Math.min(current.total-1,Math.floor(video.currentTime*rate));
    if (!video.seeking && n!==frame) { frame = n; update(); }
    animation = requestAnimationFrame(playing);
  }
  play.onclick = async ()=>{
    if (!video.paused) { select(frame); return; }
    if (frame===current.total-1) select(0);
    const active = controller;
    try {
      const playingNow = video.play();
      update();
      await playingNow;
    } catch (error) { if (error.name!=="AbortError" && active===controller) fail(); }
  };
  video.onplay = ()=>{ cancelAnimationFrame(animation); update(); playing(); };
  video.onpause = ()=>{
    cancelAnimationFrame(animation);
    if (panel.open && video.paused) update();
  };
  video.onended = ()=>{ if (panel.open) select(current.total-1); };
  video.onloadedmetadata = ()=>{
    if (!panel.open) return;
    if (video.videoWidth!==1280 || video.videoHeight!==720 ||
        Math.abs(video.duration*rate-current.total)>.05) { fail(); return; }
    select(frame);
  };
  video.onseeked = ()=>{
    if (!panel.open || video.seeking || video.error || video.readyState<2) return;
    if (video.paused && Math.floor(video.currentTime*rate)!==frame) { fail(); return; }
    ready = true;
    loading.hidden = true;
    update();
  };
  video.onerror = fail;
  document.addEventListener("visibilitychange",()=>{
    if (document.hidden && panel.open && !video.paused) select(frame);
  });

  copy.onclick = async ()=>{
    const href = "https://spikeyang1030-maker.github.io/spliceback/reveal/?f="+
      current.start+"&source="+frame+t("#en","#zh");
    clearLink();
    const id = version;
    try {
      await navigator.clipboard.writeText(href);
      if (id!==version) return;
      message.textContent = t("Source link copied","已复制原片帧链接");
    } catch {
      if (id!==version) return;
      message.textContent = t("Copy this link","请复制下面的链接");
      fallback.value = href;
      fallback.hidden = false;
      fallback.select();
    }
    message.hidden = false;
  };
  byId("back").onclick = ()=>panel.close();
  function release() {
    if (!controller) return;
    controller.abort();
    controller = undefined;
    clearLink();
    cancelAnimationFrame(animation);
    video.pause();
    video.removeAttribute("src");
    video.load();
    if (url) URL.revokeObjectURL(url);
    url = undefined;
  }
  panel.onclose = ()=>{ if (!panel.open) release(); };

  async function open(cut, length, requested) {
    if (panel.open) return;
    release();
    current = cut;
    end = cut.first+length;
    frame = requested ?? earlier();
    ready = false;
    seek.max = String(cut.total-1);
    const bar = byId("bar");
    bar.style.setProperty("--from",100*cut.first/cut.total+"%");
    bar.style.setProperty("--to",100*end/cut.total+"%");
    loading.textContent = t("Loading the original…","正在加载原片…");
    loading.hidden = false;
    panel.showModal();
    language();
    controller = new AbortController();
    const {signal} = controller;
    const path = "takes/"+cut.name;
    try {
      // Fetch one complete small clip so frame seeks also work on hosts
      // that respond to range requests with the whole file.
      if (location.protocol==="file:") video.src = path;
      else {
        const response = await fetch(path,{mode:"same-origin",signal});
        if (!response.ok) throw new Error("Source unavailable");
        const blob = await response.blob();
        if (!panel.open || signal.aborted) return;
        video.src = url = URL.createObjectURL(blob);
      }
      video.load();
    } catch { if (!signal.aborted) fail(); }
  }
  return {open,language};
}
