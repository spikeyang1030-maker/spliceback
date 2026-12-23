import { controls, t, translateLabels } from "./controls.ts";
export { explain, save, t, translateLabels } from "./controls.ts";
export const { el, button, input, dialog, video, write, show, range } = controls();

export function translate(toggle = false) {
  translateLabels(toggle);
  document.title = t("SpliceBack · Recover a video timeline", "SpliceBack · 找回剪辑时间线");
  for (const [id,en,zh] of [
    ["prev","Previous frame","上一帧"], ["next","Next frame","下一帧"],
    ["scan","Inspect source frame","查看原素材帧"], ["playhead","Timeline frame","成片帧"],
    ["offset","Source in","素材入点"], ["frame","Frame","帧"],
    ["probe","Compare within this shot","对比镜头内的位置"],
  ]) {
    el(id).title = t(en,zh);
    el(id).setAttribute("aria-label", t(en,zh));
  }
  document.querySelectorAll(".close").forEach(b => b.setAttribute("aria-label", t("Close","关闭")));
}
