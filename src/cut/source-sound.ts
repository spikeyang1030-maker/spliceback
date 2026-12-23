import type { Clip, Edit } from "../core/types.ts";
import type { Mix } from "../core/mix.ts";
import { button, el, input, show, t, video, write } from "./view.ts";

const deck = video("picture");
const listen = button("hearTake");
const option = input("takeSound");
let probe: Worker | undefined;
let used: Clip[] = [];
let current = "";
type Status = Mix["status"];
let checked = new Map<string, Status>();

function update() {
  const canListen = checked.get(current) === "ready";
  if (!canListen) deck.muted = true;
  listen.hidden = !canListen;
  listen.title = t("Preview source audio", "试听原片声音");
  listen.setAttribute("aria-label", listen.title);
  listen.setAttribute("aria-pressed", String(!deck.muted));
  el("takeSpeaker").setAttribute("d", deck.muted ? "M17 10l5 5m0-5-5 5" :
    "M16 8q4 4 0 8M19 5q6 7 0 14");

  const problem = used.find(clip => checked.get(clip.id) !== "ready");
  option.disabled = !used.length || !!problem;
  if (option.disabled) option.checked = false;
  show("takeChoice", !option.disabled);
  if (!problem) {
    write("takeNote", t("Each cut carries its own sound in Shotcut. The finished mix stays out. MP4 exports are silent.",
      "在 Shotcut 中，每个镜头都带上原片声音。成片配乐不会跟随改剪。MP4 仍为静音。"));
    return;
  }
  if (probe) {
    write("takeNote", t("Checking audio in the takes…", "正在检查原片声音…"));
    return;
  }
  const reasons = {
    silent: t("has no audio track.", "没有音轨。"),
    multiple: t("has more than one audio track.", "有多条音轨。"),
    unsupported: t("needs mono or stereo AAC-LC at 44.1 or 48 kHz.", "需要 44.1 或 48 kHz 的单声道或立体声 AAC-LC。"),
    timing: t("has audio timing that does not match the video.", "音轨时间与画面不符。"),
    unknown: t("could not be checked for audio.", "音轨检查失败。"),
    ready: "",
  };
  const allSilent = used.every(clip => checked.get(clip.id) === "silent");
  write("takeNote", t("Picture only. ", "仅导出画面。") + (allSilent ?
    t("These takes have no audio tracks.", "这些原片没有音轨。") :
    problem.name + " " + reasons[checked.get(problem.id) ?? "unknown"]));
}

listen.onclick = () => {
  if (checked.get(current) !== "ready") return;
  deck.muted = !deck.muted;
  update();
};

export function selectTake(id: string) {
  if (current !== id) deck.muted = true;
  current = id;
  update();
}

export function clearSound() {
  probe?.terminate();
  probe = undefined;
  current = "";
  used = [];
  checked.clear();
  option.checked = false;
  option.disabled = true;
  deck.muted = true;
  listen.hidden = true;
}

// Re-check the actual files after relinking or a change of source. Keep the
// player and the export choice independent, both off until explicitly selected.
export function checkTakes(edit: Edit, files: File[], createWorker: () => Worker) {
  clearSound();
  const ids = new Set(edit.segments.map(s => s.match!.sourceId));
  const inputs = edit.sources.map((clip,i) => ({clip,file:files[i]})).filter(p => ids.has(p.clip.id));
  used = inputs.map(p => p.clip);
  try {
    const task = probe = createWorker();
    const finish = (results: [string,Status][]) => {
      if (probe !== task) return;
      checked = new Map(results);
      task.terminate();
      probe = undefined;
      update();
    };
    task.onmessage = event => finish(event.data);
    task.onerror = () => finish([]);
    task.postMessage({probe:inputs});
  } catch {
    probe?.terminate();
    probe = undefined;
  }
  update();
}

export function useSourceSound() {
  return !option.disabled && option.checked && used.length > 0 &&
    used.every(clip => checked.get(clip.id) === "ready");
}
