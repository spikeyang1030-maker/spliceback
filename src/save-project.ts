import type { Edit } from "./core/types.ts";
import { saveSession } from "./core/session.ts";
import { controls, explain, save, t } from "./controls.ts";
import { planTrims, savedProject, type Project } from "./workspace.ts";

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
    write("saveTitle", edit.reference.name);
    show("trimNote", !!(trimmed || dropped));
    write("trimNote", [
      trimmed && t("Includes trims on " + trimmed + " shot(s). Reopen with SpliceBack 0.5 or later.",
        "包含 " + trimmed + " 段修剪。请用 SpliceBack 0.5 或更新版本打开。"),
      dropped && t("Saving resets trims on " + dropped + " shot(s) you split or reassigned. Cancel to undo those changes first.",
        "保存会重置 " + dropped + " 段已切开或更换素材的修剪。可取消保存，先撤销这些改动。"),
    ].filter(Boolean).join(" "));
    write("saveError","");
    const submit = button("saveProgress");
    submit.disabled = false;
    submit.onclick = async () => {
      submit.disabled = true;
      try {
        const data = await saveSession(edit,project.files,frame,changes);
        if (!modal.open || generation !== id) return;
        save(edit.reference.name.replace(/\.[^.]*$/,"") + ".spliceback.json",data,"application/json");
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
