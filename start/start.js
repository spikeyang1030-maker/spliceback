"use strict";
const byId=id=>document.getElementById(id);
const film=byId("film"), start=byId("play"), parts=byId("parts");
const cards=Array.from(byId("shots").querySelectorAll("button"));
const lengths=[55,63,67,55];
const number=n=>String(n+1).padStart(2,"0");
const labelled=Array.from(document.querySelectorAll("[data-zh]"),node=>[node,node.textContent]);
let chinese=location.hash==="#zh" || (location.hash!=="#en" && navigator.language.toLowerCase().startsWith("zh"));
const t=(en,zh)=>chinese?zh:en;
let current=0, order=[], ticket=0, tick=0;
function paint() {
  const pos=Math.min(240,Math.max(0,film.currentTime*24 || 0));
  byId("rail").lastElementChild.style.left=Math.min(99.9,pos/2.4)+"%";
  let time=0;
  order.forEach((id,i)=>{
    const end=time+lengths[id];
    parts.children[i].classList.toggle("on",pos>=time && (pos<end || i===3));
    time=end;
  });
}
function draw() {
  paint();
  if (!film.paused && !film.ended) tick=requestAnimationFrame(draw);
}
function state() {
  byId("state").textContent=current===0?t("Original order","原片顺序"):
    t("Shot "+number(current)+" first","镜头 "+number(current)+" 先出场");
  byId("range").textContent=order.map(number).join(" → ");
}
function address() {
  const url=new URL(location.href);
  url.search="";
  if (current) url.searchParams.set("first",String(current+1));
  url.hash=t("en","zh");
  if (location.protocol!=="file:") history.replaceState(null,"",url);
}
function labels() {
  document.documentElement.lang=t("en","zh-CN");
  document.title=t("SpliceBack · Turn one video into editable shots","SpliceBack · 把一条成片拆回可编辑的镜头");
  byId("lang").textContent=t("中文","EN");
  labelled.forEach(([node,en])=>node.textContent=t(en,node.dataset.zh));
  document.querySelectorAll("[data-app]").forEach(link=>link.hash=t("en","zh"));
  film.setAttribute("aria-label",t("Ten-second silent edit","十秒静音预览"));
  start.setAttribute("aria-label",t("Play","播放"));
  cards.forEach((node,i)=>{
    const name=node.querySelector("b").textContent;
    node.setAttribute("aria-label",t("Start with shot "+number(i)+", "+name,"从镜头 "+number(i)+" "+name+" 开始"));
  });
  state();
}
function play() {
  const requested=++ticket;
  start.hidden=true;
  film.controls=true;
  film.play().catch(()=>{
    if (requested===ticket && film.paused && !film.error) start.hidden=false;
  });
}
function select(index,preview) {
  ++ticket;
  cancelAnimationFrame(tick);
  film.pause();
  film.controls=false;
  byId("error").hidden=true;
  const changed=current!==index;
  current=index;
  order=[index,...[0,1,2,3].filter(i=>i!==index)];
  parts.replaceChildren(...order.map(id=>{
    const segment=document.createElement("b");
    segment.style.flex=String(lengths[id])+" 1 0%";
    segment.textContent=number(id);
    return segment;
  }));
  cards.forEach((card,i)=>card.setAttribute("aria-pressed",String(i===index)));
  const n=current+1;
  if (changed || film.error) {
    film.poster="open-"+n+".jpg";
    film.src="cut-"+n+".mp4";
    film.load();
  } else if (film.readyState) film.currentTime=0;
  byId("movie").href="cut-"+n+".mp4";
  byId("project").href="shots-"+n+".zip";
  byId("movie").download="SpliceBack-"+number(index)+".mp4";
  byId("project").download="SpliceBack-"+number(index)+".zip";
  start.hidden=false;
  paint();
  state();
  if (preview) { address(); play(); }
}
cards.forEach((card,i)=>card.onclick=()=>select(i,true));
start.onclick=play;
film.onplay=()=>{start.hidden=true;film.controls=true;};
film.onplaying=()=>{cancelAnimationFrame(tick);draw();};
film.onpause=()=>{cancelAnimationFrame(tick);paint();};
film.onseeked=film.ontimeupdate=paint;
film.onended=()=>{start.hidden=false;};
film.onerror=()=>{
  if (!film.error) return;
  byId("error").hidden=false;
  start.hidden=true;
};
byId("lang").onclick=()=>{chinese=!chinese;labels();address();};
const first=new URLSearchParams(location.search).get("first");
select(/^[1-4]$/.test(first)?Number(first)-1:0,false);
labels();
