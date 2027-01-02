import type { SavedPlan } from "./saved-plan";

/** The planner's steps, in order. */
export const STEPS = [
  { id: "people", label: "People" },
  { id: "budget", label: "Budget" },
  { id: "food", label: "Food" },
  { id: "dinners", label: "Dinners" },
  { id: "list", label: "List" },
] as const;

export type StepId = (typeof STEPS)[number]["id"];
/** "done" follows the last step; "check" is the visit after the shop. */
export type PlanView = StepId | "done" | "check";

type Progress = Pick<SavedPlan, "dinners" | "madeFor" | "upToDate" | "shopped">;

export function canOpen(view: PlanView, plan: Progress): boolean {
  if (view === "dinners") return plan.dinners.length > 0 || plan.madeFor !== null;
  if (view === "list") return plan.dinners.length > 0;
  if (view === "done") return plan.dinners.length > 0 && plan.upToDate;
  if (view === "check") return plan.shopped !== null;
  return true;
}

/** The screen an address asks for, or where the plan was left. */
export function viewFor(asked: string | null, plan: Progress): PlanView {
  const views: PlanView[] = [...STEPS.map(({ id }) => id), "done", "check"];
  const view = views.find((id) => id === asked);
  if (view && canOpen(view, plan)) return view;
  if (canOpen("done", plan)) return "done";
  return plan.dinners.length > 0 ? "dinners" : "people";
}
