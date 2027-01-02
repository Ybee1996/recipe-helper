import { isCalendarDate } from "./calendar";
import type { BuyChoices, PlanRules } from "./planner";
import type { ShoppedLine, Swap } from "./price-checks";
import { SHOPS, type ShopId } from "./prices";
import { STANDARDS } from "./standards";
import { DIETARY_FILTERS, isProtein } from "./types";

/** The plan being worked on, kept on this device until it is saved. */
export const PLAN_KEY = "recipe-box-meal-plan";

/** Marks a plan's shopping list items, so saving again replaces them. */
export const PLAN_LIST_SOURCE = "meal-plan";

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
  /** The choices the dinners were picked for, to tell when they've changed. */
  madeFor: string | null;
  /** The last list made, kept until its prices are checked after the shop. */
  shopped: Shopped | null;
}

export interface Shopped {
  shop: ShopId;
  lines: ShoppedLine[];
  /** Line totals changed so far, or null for "didn't buy it", by line. */
  paid: Record<number, number | null>;
  /** Bought in place of what was suggested, by line. */
  swaps: Record<number, Swap>;
  usedCard: boolean;
  checked: boolean;
}

export const MAX_PEOPLE = 8;
export const MAX_NIGHTS = 7;
export const MAX_SERVES = 12;

export const NEW_PLAN: SavedPlan = {
  shop: "sainsburys",
  rules: { budgetPence: 4000, people: 2, serves: 4, nights: 5, maxMinutes: null, proteins: [], dietary: [], standards: [] },
  start: null,
  dinners: [],
  choices: {},
  saved: null,
  upToDate: false,
  madeFor: null,
  shopped: null,
};

/**
 * Changes whenever the dinners should be picked again. Not for the shop: the
 * point of comparing shops is to price the same dinners elsewhere.
 */
export const choicesKey = ({ rules }: Pick<SavedPlan, "rules">) =>
  // Left out when empty, so plans from before it existed still count as current.
  JSON.stringify({ ...rules, standards: rules.standards.length ? rules.standards : undefined });

/** True when the dinners weren't picked for the current choices. */
export const isStale = (plan: Pick<SavedPlan, "rules" | "dinners" | "madeFor">) =>
  plan.dinners.length > 0 && plan.madeFor !== choicesKey(plan);

/** Once every evening it put on the calendar has passed, a plan makes way for the next. */
export function dropFinished(plan: SavedPlan, today: string): SavedPlan {
  if (!plan.upToDate || !plan.saved?.length || plan.saved.some(({ cookDate }) => cookDate >= today)) return plan;
  return { ...NEW_PLAN, rules: plan.rules, shopped: plan.shopped };
}

function parseShopped(value: unknown): Shopped | null {
  const shopped = value as Partial<Shopped> | null | undefined;
  const shop = SHOPS.find(({ id }) => id === shopped?.shop)?.id;
  if (!shopped || !shop || !Array.isArray(shopped.lines)) return null;
  const sound = shopped.lines.every(
    (line) =>
      typeof line?.item === "string" &&
      typeof line.pack === "string" &&
      [line.size, line.count, line.pence, line.online].every((n) => Number.isFinite(n) && n > 0),
  );
  if (!sound || !shopped.lines.length) return null;
  return {
    shop,
    lines: shopped.lines,
    paid: Object.fromEntries(
      Object.entries(shopped.paid ?? {}).filter(([, pence]) => pence === null || Number.isInteger(pence)),
    ),
    swaps: Object.fromEntries(
      Object.entries(shopped.swaps ?? {}).filter(
        ([, swap]) => typeof swap?.name === "string" && swap.name && swap.size > 0 && swap.count > 0,
      ),
    ),
    usedCard: shopped.usedCard === true,
    checked: shopped.checked === true,
  };
}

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
      standards: STANDARDS.map(({ id }) => id).filter((id) => list(rules.standards).includes(id)),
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
    madeFor: typeof value.madeFor === "string" ? value.madeFor : null,
    shopped: parseShopped(value.shopped),
  };
}
