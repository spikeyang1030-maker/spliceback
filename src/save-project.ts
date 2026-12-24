import { wideExercise, clockExercise } from "./sample.ts";
import type { Edit } from "./core/types.ts";
import { saveSession, hasCropPaths } from "./core/session.ts";
import { controls, explain, save, t } from "./controls.ts";
import { planTrims, savedProject, type Project } from "./workspace.ts";

declare const FIELD:boolean;
declare const SOUND_DEMO:boolean;

// Each view opens the same project format and describes any resets before
// saving. Dismissing or replacing the dialog invalidates an in-flight save.
export function bindSave(snapshot: () => {project:Project; edit:Edit; frame:number}) {
  const {button,dialog,write,show} = controls();
  const modal = dialog("saved");
  let generation = 0;
  button("saveSession").onclick = () => {
    const {project,edit,frame} = snapshot();
    const {changes,dropped} = planTrims(project,edit);
    const trimmed = changes?.filter(a => a.before || a.after).length ?? 0;
    const id = ++generation;
    const exercise = wideExercise() ? t("Landscape","横屏") : clockExercise() ? t("Clock","机械钟") : SOUND_DEMO ? t("Sound", "有声") : FIELD ? t("Street crossing", "雁群") : t("Road trip", "灯塔");
    const filename = wideExercise() ? "SpliceBack-Wide.html" : clockExercise() ? "SpliceBack-Clock.html" : SOUND_DEMO ? "SpliceBack-Sound.html" : FIELD ? "SpliceBack-Camera.html" : "SpliceBack-Cut.html";
    write("saveTitle", edit.reference.name);
    show("sampleHint", project.sample);
    write("sampleHint", t("To reuse the embedded media, reopen the " + exercise + " exercise or " + filename + ".",
      "要使用内置素材，请重新打开「" + exercise + "」示例或 " + filename + "。"));
    show("trimNote", !!(trimmed || dropped || edit.portrait));
    write("trimNote", [
      hasCropPaths(edit) ? t("Moving crops use version 4. Reopen with SpliceBack 0.6 or later.",
        "移动取景轨迹使用第 4 版格式，请用 SpliceBack 0.6 或更高版本打开。") :
      edit.portrait && t("Landscape projects use version 3. Reopen with SpliceBack 0.6 or later.",
        "横屏项目使用第 3 版格式，请用 SpliceBack 0.6 或更高版本打开。"),
      trimmed && edit.portrait && t("Includes trims on " + trimmed + " shot(s).","包含 " + trimmed + " 段修剪。"),
      trimmed && !edit.portrait && t("Includes trims on " + trimmed + " shot(s). Reopen with SpliceBack 0.5 or later.",
        "包含 " + trimmed + " 段修剪。请用 SpliceBack 0.5 或更新版本打开。"),
      dropped && t("Saving resets trims on " + dropped + " shot(s) you split, joined or reassigned. Cancel to undo those changes first.",
        "保存会重置 " + dropped + " 段已切开、合并或更换素材的修剪。可取消保存，先撤销这些改动。"),
    ].filter(Boolean).join(" "));
    write("saveError","");
    const submit = button("saveProgress");
    submit.disabled = false;
    submit.onclick = async () => {
      submit.disabled = true;
      try {
        const data = await saveSession(edit,project.files,frame,changes);
        if (!modal.open || generation !== id) return;
        const stem = project.sample && SOUND_DEMO ? "road-trip-sound" : edit.reference.name.replace(/\.[^.]*$/,"");
        save(stem + ".spliceback.json",data,"application/json");
        savedProject(project,edit,changes);
        show("changed",false);
        modal.close();
      } catch (e) {
        if (modal.open && generation === id) write("saveError",explain((e as Error).message));
      } finally {
        if (generation === id) submit.disabled = false;
      }
    };
    modal.showModal();
  };
}
