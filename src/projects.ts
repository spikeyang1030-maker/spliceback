import type { Project } from "./workspace.ts";
import { bindSave } from "./save-project.ts";
import { isSampleSet, sampleMedia } from "./sample.ts";
import { MAX_SESSION_BYTES, inspectSession, restoreSession } from "./core/session.ts";
import { currentEdit, currentFrame } from "./editor.ts";
import { button, dialog, el, explain, input, show, t, video, write } from "./view.ts";

type Saved = Pick<Project,"edit"|"files"|"frame"|"trims">;

export function enableProjects(
  active: () => Project, reopen: (saved: Saved, sample: boolean) => void,
) {
  const project = dialog("projectFile");
  let text = "", selected:File[] = [];
  let expected: Array<{name:string, size:number}> = [];
  let generation = 0;

  function message(error: unknown) {
    return explain(error instanceof Error ? error.message : "SESSION");
  }
  function refresh() {
    show("mediaDrop", !!text);
    show("reopenSample", !!text && isSampleSet(expected));
    button("restore").disabled = !text || expected.length !== selected.length;
    write("mediaCount", selected.length + " / " + expected.length + t(" selected · Add files", " 已选 · 添加文件"));
    const list = el("selectedMedia");
    list.replaceChildren();
    selected.forEach((file,index) => {
      const b = document.createElement("button");
      b.className = "flat";
      b.textContent = file.name + " ×";
      b.onclick = () => { selected.splice(index,1); refresh(); };
      list.append(b);
    });
  }
  function reset() {
    generation++;
    expected = [];
    selected = [];
    text = "";
    el("assetList").replaceChildren();
    write("sessionName",t("Drop or choose a project file","拖入或选择项目文件"));
    write("sessionError","");
    refresh();
  }
  button("resume").onclick = () => {
    dialog("input").close();
    reset();
    project.showModal();
  };
  project.onclose = reset;

  async function readProject(file:File) {
    reset();
    const id = generation;
    try {
      if (!file.size || file.size > MAX_SESSION_BYTES) throw new Error("SESSION");
      const data = await file.text();
      if (generation !== id) return;
      expected = inspectSession(data);
      text = data;
      write("sessionName", file.name);
      for (const [i,entry] of expected.entries()) {
        const row = document.createElement("div");
        row.textContent = (i ? "" : t("Finished video · ","成片 · ")) + entry.name;
        el("assetList").append(row);
      }
      refresh();
    } catch(e) {
      if (id === generation) write("sessionError", message(e));
    }
  }
  for (const [id,name] of [["sessionDrop","sessionFile"],["mediaDrop","relinkMedia"]]) {
    const picker = input(name), drop = el(id);
    const add = (files?: FileList | null) => {
      if (!files?.length) return;
      if (id === "sessionDrop") void readProject(files[0]);
      else {
        write("sessionError","");
        if (selected.length + files.length > expected.length) {
          write("sessionError", t("Too many files. Remove extras or choose fewer at once.","文件过多，请移除多余文件或分批选择。"));
        } else selected.push(...Array.from(files));
        refresh();
      }
      picker.value = "";
    };
    picker.onchange = () => add(picker.files);
    drop.ondragover = e => { e.preventDefault(); drop.classList.add("over"); };
    drop.ondragleave = () => drop.classList.remove("over");
    drop.ondrop = e => { e.preventDefault(); drop.classList.remove("over"); add(e.dataTransfer?.files); };
  }
  async function restore(sample: boolean) {
    const id = ++generation;
    button("restore").disabled = button("reopenSample").disabled = true;
    write("sessionError","");
    try {
      const result = await restoreSession(text, sample ? sampleMedia(expected[0].size) : selected.slice());
      if (id === generation && project.open) {
        project.close();
        reopen(result,sample);
      }
    } catch(e) {
      const mismatch = sample && e instanceof Error && e.message === "SESSION_FILES";
      if (id === generation) write("sessionError", mismatch ? explain("SESSION_SAMPLE") : message(e));
    } finally {
      button("reopenSample").disabled = false;
      refresh();
    }
  }
  button("restore").onclick = () => restore(false);
  button("reopenSample").onclick = () => restore(true);

  bindSave(() => {
    video("ref").pause();
    return { project:active(), edit:currentEdit(), frame:currentFrame() };
  });
}
