import type { Mix } from "./core/mix.ts";
import { button, el, input, show, t, video, write } from "./view.ts";

const monitor = video("ref");
const listen = button("listen");
const option = input("mix");
let mix: Mix = { status: "silent" };

function preview() {
  listen.title = t("Preview finished audio", "试听成片声音");
  listen.setAttribute("aria-label", listen.title);
  listen.setAttribute("aria-pressed", String(!monitor.muted));
  el("speaker").setAttribute("d", monitor.muted ? "M17 10l5 5m0-5-5 5" :
    "M16 8q4 4 0 8M19 5q6 7 0 14");
}
listen.onclick = () => {
  monitor.muted = !monitor.muted;
  preview();
};

export function setMix(result: Mix) {
  mix = result;
  // Neither monitoring nor export consent carries over to different media.
  monitor.muted = true;
  option.checked = false;
  show("listen", mix.status === "ready");
  preview();
}

export function mixForExport() {
  return mix.status === "ready" && !option.disabled && option.checked;
}

export function updateSound(format: string) {
  preview();
  const allowsMix = format === "mlt" || format === "otio";
  const available = allowsMix && mix.status === "ready";
  option.disabled = !available;
  if (!available) option.checked = false;
  show("mixChoice", available);
  show("mixNote", format !== "csv");
  if (!allowsMix) {
    write("mixNote", t("Video only. Use MLT or OTIO for a compatible audio mix.",
      "此格式仅导出视频轨。如需保留兼容的成片混音，请选择 MLT 或 OTIO。"));
    return;
  }
  let note: string;
  switch (mix.status) {
    case "ready": {
      const channels = mix.channels === 2 ? t("Stereo", "立体声") : t("Mono", "单声道");
      note = channels + " · " + mix.sampleRate / 1000 + " kHz · " +
        t("One continuous mix. Keep the finished video and check sync after editing.",
          "整段混音会引用成片文件。请保留该文件，改剪后检查声画同步。");
      break;
    }
    case "silent":
      note = t("This video has no audio track.", "成片没有音轨。");
      break;
    case "multiple":
      note = t("Video only. The finished video has several audio tracks. Use a single mix.",
        "成片含有多条音轨，此次只导出画面。如需带声音，请先混成一条音轨。");
      break;
    case "timing":
      note = t("Video only. Audio timing differs from the picture or contains gaps.",
        "成片音轨与画面的时间范围不同，或音轨存在间断。此次只导出画面。");
      break;
    case "unsupported":
      note = t("Video only. For A1, use mono or stereo AAC-LC at 44.1 or 48 kHz.",
        "此次只导出画面。A1 轨支持 44.1 或 48 kHz 的单声道或立体声 AAC-LC。");
      break;
    case "unknown":
      note = t("Could not verify the audio. Exporting video only.", "无法核实音轨，此次只导出画面。");
  }
  write("mixNote", note);
}
