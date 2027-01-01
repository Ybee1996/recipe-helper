import { basketQty, priceBasket, type Basket, type PricedIngredient } from "./basket";
import { cookMinutes } from "./cook-time";
import { applyFilters } from "./filters";
import { catalogueKey, isStaple, isTapWater } from "./price-catalogue";
import type { Standard } from "./standards";
import type { DietaryFilter, Protein, Recipe } from "./types";

/** Over budget by up to this much is fine; beyond it the plan is marked. */
export const SLIGHTLY_OVER = 0.1;

export interface PlanRules {
  budgetPence: number;
  /** How many eat each evening. */
  people: number;
  /** How many portions each meal makes; spares are eaten on later evenings. */
  serves: number;
  /** Evenings to cover. */
  nights: number;
  maxMinutes: number | null;
  /** Empty means any dinner. */
  proteins: Protein[];
  dietary: DietaryFilter[];
  /** Free range or organic, wherever a shop sells it. */
  standards: Standard[];
}

/** "Need it" (true) or "got it" (false), by ingredient, where someone said so. */
export type BuyChoices = Record<string, boolean>;

/** A recipe and how many portions to make of it. */
export interface Meal {
  recipe: Recipe;
  serves: number;
}

/** Evenings one cook-up feeds everyone for. */
export const eveningsFor = (serves: number, people: number) => Math.max(1, Math.floor(serves / people));

/** Meals to cook so that, with those already kept, every evening is covered. */
export function mealsToAdd(rules: PlanRules, kept: readonly { serves: number }[]): number {
  const covered = kept.reduce((sum, { serves }) => sum + eveningsFor(serves, rules.people), 0);
  return Math.max(0, Math.ceil((rules.nights - covered) / eveningsFor(rules.serves, rules.people)));
}

/** How many meals, from the first, are enough to cover every evening. */
export function mealsNeeded(rules: PlanRules, meals: readonly { serves: number }[]): number {
  const enough = meals.findIndex((_, i) => mealsToAdd(rules, meals.slice(0, i + 1)) === 0);
  return enough < 0 ? meals.length : enough + 1;
}

export interface PlanItem {
  key: string;
  /** Each recipe's own amount. */
  uses: { qty: string; recipe: string }[];
  staple: boolean;
  buy: boolean;
}

export type BudgetStatus = "within" | "slightly-over" | "over";

export function budgetStatus(pence: number, budgetPence: number): BudgetStatus {
  if (pence <= budgetPence) return "within";
  return pence <= budgetPence * (1 + SLIGHTLY_OVER) ? "slightly-over" : "over";
}

/** Everything the recipes use, merged, with whether it needs buying. */
export function planItems(meals: readonly Meal[], choices: BuyChoices): PlanItem[] {
  const items = new Map<string, PlanItem>();
  for (const { recipe, serves } of meals) {
    const all = [
      ...recipe.ingredients.map((item) => ({ item, pantry: Boolean(item.pantry) })),
      ...recipe.pantry.map((item) => ({ item, pantry: true })),
    ];
    for (const { item, pantry } of all) {
      if (!item.name.trim() || isTapWater(item.name)) continue;
      const key = catalogueKey(item.name);
      const staple = pantry || isStaple(item.name);
      const known = items.get(key);
      const entry: PlanItem = known ?? { key, uses: [], staple, buy: false };
      // One recipe listing it as a normal ingredient is enough to buy it.
      entry.staple = entry.staple && staple;
      entry.buy = Object.hasOwn(choices, key) ? choices[key] : !entry.staple;
      entry.uses.push({ qty: basketQty(item, serves, recipe.servings || 2), recipe: recipe.title });
      if (!known) items.set(key, entry);
    }
  }
  return [...items.values()];
}

export function planBasket(items: readonly PlanItem[], prices: readonly PricedIngredient[]): Basket {
  return priceBasket(
    items.filter((item) => item.buy).flatMap(({ key, uses }) => uses.map(({ qty }) => ({ name: key, qty }))),
    prices,
  );
}

/** Recipes the rules allow. Ones with no cooking time to go on are let through. */
export function eligibleRecipes(recipes: readonly Recipe[], rules: PlanRules): Recipe[] {
  return applyFilters([...recipes], { proteins: rules.proteins, dietary: rules.dietary }).filter(
    (recipe) =>
      recipe.ingredients.length > 0 &&
      (rules.proteins.length > 0 || recipe.protein !== "dessert") &&
      (rules.maxMinutes === null || (cookMinutes(recipe) ?? 0) <= rules.maxMinutes),
  );
}

/** Repeatable random numbers from 0 to 1. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MAX_CANDIDATES = 80;
const UNDER_BUDGET_WEIGHT = 0.08;

/** Title words that don't say what kind of dinner it is. */
const PLAIN_WORDS = new Set(
  "with and the style rice chicken beef pork fish veggie mince garlic roasted roast quick easy creamy spiced spicy zesty sauce topped loaded".split(" "),
);

function dishWords(title: string): string[] {
  const words = title.toLowerCase().split(/[^a-z]+/).filter((word) => word.length > 2);
  return [...new Set(words.map((word) => word.replace(/s$/, "")))].filter((word) => !PLAIN_WORDS.has(word));
}

const sameDinner = (a: Recipe, b: Recipe) =>
  a.id === b.id || a.title.trim().toLowerCase() === b.title.trim().toLowerCase();

/** How much a dinner had `days` ago counts against it: most at first, gone in ten weeks. */
const tooSoon = (days: number) => (days <= 14 ? 600 : Math.max(0, 600 * (1 - (days - 14) / 56)));

/**
 * Picks dinners whose whole shop fits the budget. Judging the shop as one
 * basket is what makes recipes that share a pack worth cooking together.
 * Everything is scored in pence, so the weights below read as money.
 */
export function buildPlan({
  recipes,
  rules,
  prices,
  choices = {},
  slots,
  avoid = [],
  recent = {},
  seed,
}: {
  recipes: readonly Recipe[];
  rules: PlanRules;
  prices: readonly PricedIngredient[];
  choices?: BuyChoices;
  /** One entry per meal: what to keep there, or how many a new one serves. */
  slots: readonly { id: string | null; serves: number }[];
  /** Ids not to suggest. */
  avoid?: readonly string[];
  /** Days since each recipe was last cooked; 0 if it is already planned. */
  recent?: Readonly<Record<string, number>>;
  seed: number;
}): Meal[] {
  const next = random(seed);
  const byId = new Map(recipes.map((recipe) => [recipe.id, recipe]));
  const plan: (Recipe | null)[] = slots.map(({ id }) => (id ? (byId.get(id) ?? null) : null));
  const open = plan.flatMap((recipe, i) => (recipe ? [] : [i]));
  const taken = new Set([...plan.flatMap((recipe) => (recipe ? [recipe.id] : [])), ...avoid]);
  const pool = eligibleRecipes(recipes, rules)
    .filter((recipe) => !taken.has(recipe.id))
    .map((recipe) => ({ recipe, luck: next() }))
    .sort((a, b) => a.luck - b.luck)
    .slice(0, MAX_CANDIDATES);

  const words = new Map<string, string[]>();
  for (const recipe of [...pool.map((entry) => entry.recipe), ...plan]) {
    if (recipe) words.set(recipe.id, dishWords(recipe.title));
  }
  // By title, as two cards for one dish are the same dinner to whoever eats it.
  const lastHad = new Map<string, number>();
  for (const [id, days] of Object.entries(recent)) {
    const title = byId.get(id)?.title.trim().toLowerCase();
    if (title) lastHad.set(title, Math.min(days, lastHad.get(title) ?? Infinity));
  }
  const appeal = new Map<string, number>();
  for (const { recipe, luck } of pool) {
    appeal.set(
      recipe.id,
      luck * 300 -
        (recipe.rating ?? 3) * 60 -
        (recipe.favourite ? 150 : 0) +
        tooSoon(lastHad.get(recipe.title.trim().toLowerCase()) ?? Infinity),
    );
  }

  const toMeals = (chosen: readonly (Recipe | null)[]): Meal[] =>
    chosen.flatMap((recipe, i) => (recipe ? [{ recipe, serves: slots[i].serves }] : []));

  const score = (chosen: readonly (Recipe | null)[]) => {
    const dinners = chosen.filter((recipe): recipe is Recipe => recipe !== null);
    const basket = planBasket(planItems(toMeals(chosen), choices), prices);
    const proteins = new Map<string, number>();
    for (const { protein } of dinners) proteins.set(protein, (proteins.get(protein) ?? 0) + 1);
    const sameAgain = [...proteins.values()].reduce((sum, n) => sum + (n * (n - 1)) / 2, 0);
    // Three keemas in a week is a repeat even when the recipes differ.
    const seen = new Map<string, number>();
    let alike = 0;
    for (const { id } of dinners) {
      for (const word of words.get(id) ?? []) {
        alike += seen.get(word) ?? 0;
        seen.set(word, (seen.get(word) ?? 0) + 1);
      }
    }
    return (
      alike * 700 +
      // Within budget, cost only settles near ties: the money is there to be spent.
      basket.pence * UNDER_BUDGET_WEIGHT +
      Math.max(0, basket.pence - rules.budgetPence) * 3 +
      basket.unpriced.length * 100 +
      sameAgain * 120 +
      dinners.reduce((sum, recipe) => sum + (appeal.get(recipe.id) ?? 0), 0)
    );
  };

  // Two cards can share a title; cooking both in a week is still a repeat.
  const clashes = (recipe: Recipe, at: number) =>
    plan.some((other, i) => i !== at && other !== null && sameDinner(other, recipe));

  for (const i of open) plan[i] = pool.find(({ recipe }) => !clashes(recipe, i))?.recipe ?? null;
  // Swap one dinner at a time for whatever improves the week most.
  let best = score(plan);
  for (let pass = 0; pass < 4; pass++) {
    let improved = false;
    for (const i of open) {
      for (const { recipe } of pool) {
        if (plan[i] === recipe || clashes(recipe, i)) continue;
        const before = plan[i];
        plan[i] = recipe;
        const now = score(plan);
        if (now < best - 0.5) {
          best = now;
          improved = true;
        } else {
          plan[i] = before;
        }
      }
    }
    if (!improved) break;
  }
  return toMeals(plan);
}

/** What to pick up, short enough for the shopping list: "2×500g". */
export function packLabel(line: Basket["lines"][number]): string {
  if (line.unit === "each") {
    const units = line.packs.reduce((sum, { pack, count }) => sum + pack.size * count, 0);
    const n = Math.round(units / (line.perItem ?? 1));
    if (!line.sold) return String(n);
    return `${n} ${line.sold}${n === 1 ? "" : line.sold.endsWith("ch") ? "es" : "s"}`.slice(0, 8).trim();
  }
  const label = line.packs
    .map(({ pack, count }) => {
      const size = pack.size >= 1000 ? `${Math.round(pack.size / 100) / 10}kg` : `${Math.round(pack.size)}g`;
      return count > 1 ? `${count}×${size}` : size;
    })
    .join("+");
  // The list keeps amounts to 8 characters.
  return label.length <= 8 ? label : `${Math.ceil(line.need)}g`;
}
