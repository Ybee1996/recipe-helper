import { isCalendarDate } from "./calendar";
import type { BuyChoices, PlanRules } from "./planner";
import { SHOPS, type ShopId } from "./prices";
import { DIETARY_FILTERS, isProtein } from "./types";

/** The plan being worked on, kept on this device until it is saved. */
export const PLAN_KEY = "recipe-box-meal-plan";

export interface SavedPlan {
  shop: ShopId;
  rules: PlanRules;
  /** First night, or null for today. */
  start: string | null;
  dinners: { id: string; locked: boolean; serves: number }[];
  choices: BuyChoices;
  /** Calendar nights added by the last save, so saving again replaces them. */
  saved: { recipeId: string; cookDate: string }[] | null;
  /** Nothing has changed since the last save. */
  upToDate: boolean;
}

export const MAX_PEOPLE = 8;
export const MAX_NIGHTS = 7;
export const MAX_SERVES = 12;

export const NEW_PLAN: SavedPlan = {
  shop: "sainsburys",
  rules: { budgetPence: 4000, people: 2, serves: 4, nights: 5, maxMinutes: null, proteins: [], dietary: [] },
  start: null,
  dinners: [],
  choices: {},
  saved: null,
  upToDate: false,
};

const whole = (value: unknown, min: number, max: number, otherwise: number) =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : otherwise;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** Whatever can be made sense of; the defaults for the rest. */
export function parsePlan(raw: string | null): SavedPlan {
  let value: Partial<SavedPlan> | null = null;
  try {
    value = JSON.parse(raw ?? "null") as Partial<SavedPlan> | null;
  } catch {
    // Unreadable: start again.
  }
  if (!value || typeof value !== "object") return NEW_PLAN;
  const rules: Partial<PlanRules> = value.rules ?? {};
  const base = NEW_PLAN.rules;
  const people = whole(rules.people, 1, MAX_PEOPLE, base.people);
  return {
    shop: SHOPS.find((shop) => shop.id === value.shop)?.id ?? NEW_PLAN.shop,
    rules: {
      budgetPence: whole(rules.budgetPence, 0, 100_000, base.budgetPence),
      people,
      serves: whole(rules.serves, people, MAX_SERVES, Math.max(people, base.serves)),
      nights: whole(rules.nights, 1, MAX_NIGHTS, base.nights),
      maxMinutes: whole(rules.maxMinutes, 1, 600, 0) || null,
      proteins: list(rules.proteins).filter(isProtein),
      dietary: DIETARY_FILTERS.filter((diet) => list(rules.dietary).includes(diet)),
    },
    start: isCalendarDate(value.start) ? value.start : null,
    dinners: (list(value.dinners) as SavedPlan["dinners"])
      .filter((dinner) => typeof dinner?.id === "string")
      .slice(0, MAX_NIGHTS)
      .map(({ id, locked, serves }) => ({
        id,
        locked: Boolean(locked),
        // Plans from before meals had their own size fed everyone once.
        serves: whole(serves, 1, MAX_SERVES, people),
      })),
    choices: Object.fromEntries(
      Object.entries(value.choices ?? {}).filter(([, buy]) => typeof buy === "boolean"),
    ),
    saved: Array.isArray(value.saved)
      ? value.saved.filter((night) => typeof night?.recipeId === "string" && isCalendarDate(night.cookDate))
      : null,
    upToDate: value.upToDate === true,
  };
}
