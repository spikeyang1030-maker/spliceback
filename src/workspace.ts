import type { Join } from "./core/join.ts";
import type { Edit, Still } from "./core/types.ts";
import type { Mix } from "./core/mix.ts";
import type { Adjustment } from "./core/recut.ts";
import { adjustmentsChanged, carryAdjustments } from "./core/carry.ts";
import { t } from "./controls.ts";

export interface Project {
  files: File[];
  edit: Edit;
  stills: Still[];
  mix: Mix;
  sample: boolean;
  frame: number;
  trims?: Adjustment[];
  // null means a reopened project has potential joins awaiting an optional scan.
  joins: Join[] | null;
}

// Only the active pane has IDs in the document. The parked body keeps
// native controls, undo history and local media references in memory.
// Both modules are bundled locally. Nothing crosses a window boundary.
const other = document.querySelector<HTMLTemplateElement>("#otherPane")!;
let parked: HTMLElement = document.createElement("body");
parked.append(other.content);
other.remove();
document.body.prepend(document.querySelector("head style")!);
let active: Project | undefined;
let reviewDirty = () => false;
let saved: Pick<Project, "edit" | "trims"> | undefined;
let savedReview = () => {};
let discardReview = () => {};
let discardCut = () => {};

export function onReviewReady(dirty: () => boolean, release: () => void, mark: () => void) {
  reviewDirty = dirty;
  discardReview = release;
  savedReview = mark;
}
export function onCutReady(release: () => void) { discardCut = release; }

export function hasTrims() {
  return !!active?.trims?.some(a => a.before || a.after);
}
function rememberTrims(project: Project) {
  saved = {edit: project.edit, trims: project.trims?.map(trim => ({...trim}))};
}
export function trimsChanged() {
  return !!active && !!saved && adjustmentsChanged(saved, active);
}
export function unsaved() { return trimsChanged() || reviewDirty(); }

// Keep the review track at its original timing. Only transfer trims for
// intervals whose source and boundaries are unchanged since the last visit.
export function planTrims(project: Project, edit: Edit) {
  if (!project.trims || project.edit === edit) return {changes:project.trims, dropped:0};
  return carryAdjustments(project.edit,project.trims,edit);
}

export function savedProject(project: Project, edit: Edit, changes?: Adjustment[]) {
  if (project !== active) return;
  project.edit = edit;
  project.trims = changes;
  rememberTrims(project);
  savedReview();
}

export function activate(project: Project, from: "review" | "cut") {
  if (active !== project) {
    if (from === "review") discardCut();
    else discardReview();
    active = project;
    rememberTrims(project);
  }
}

function switchPane() {
  const body = document.body;
  parked.dataset.pane = body.dataset.pane === "cut" ? "review" : "cut";
  document.body = parked;
  parked = body;
  window.scrollTo(0,0);
}

export async function review(project: Project) {
  switchPane();
  const editor = await import("./app.ts");
  editor.enterReview(project);
}

export async function trim(project: Project, edit: Edit, frame: number) {
  if (edit.segments.some(s => !s.match)) return;
  if (project.trims && project.edit !== edit) {
    const { changes, dropped } = planTrims(project, edit);
    if (dropped && !confirm(t(
      "Reset trims on " + dropped + " changed shot(s)? Trims on unchanged shots will stay.",
      "有 " + dropped + " 段的来源或剪点已改变，是否重置这些镜头的修剪？其他镜头的修剪会保留。"
    ))) return;
    project.trims = changes;
  }
  project.edit = edit;
  project.frame = frame;
  switchPane();
  const cut = await import("./cut/app.ts");
  cut.enterCut(project);
}

window.addEventListener("beforeunload", event => {
  if (unsaved()) { event.preventDefault(); event.returnValue = true; }
});

if (document.body.dataset.pane === "cut") {
  import("./cut/app.ts").then(cut => cut.startCut());
} else {
  import("./app.ts").then(editor => editor.startReview());
}
