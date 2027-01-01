import { qtyForServings } from "./filters";
import { parseLeadingNumber, scaledQtyForServings } from "./scale-qty";
import type { Ingredient } from "./types";

/** Everything is counted in one of these once a recipe quantity is converted. */
export type BaseUnit = "g" | "ml" | "each";

export interface Pack {
  name: string;
  /** How much one pack holds, in the ingredient's base unit. */
  size: number;
  /** Normal shelf price, without a loyalty card. */
  pence: number;
  /** Price with the shop's loyalty card, when lower. */
  cardPence?: number;
  note?: string;
  /** When the household last paid this price. */
  checkedAt?: string;
}

export type Quality = "free_range" | "organic";

type Estimate = "other shops" | "typical price";

export interface PricedIngredient {
  key: string;
  unit: BaseUnit;
  /** Recipe names that mean this ingredient, besides the key. */
  aliases?: string[];
  /** Base units in one of each other unit, e.g. { sachet: 30 }. */
  convert?: Record<string, number>;
  /** Grams in one, when recipes may give either a count or a weight. */
  gramsEach?: number;
  /** What one item is called in the shop, and how many units it holds. */
  sold?: string;
  perItem?: number;
  /** Set when the packs aren't this shop's own price. */
  estimate?: Estimate;
  /** What kind of food it is, where free range or organic makes sense. */
  group?: "animal" | "veg";
  /** Its free range and organic versions; null where no shop lists one. */
  better?: Partial<Record<Quality, { packs: Pack[]; estimate?: Estimate } | null>>;
  /** Set when the packs are the version asked for. */
  standard?: Quality;
  /** Set when that version was asked for but no shop lists one. */
  unmet?: Quality;
  /** Lasts for weeks once opened, so a later week may not need to buy it. */
  keeps: boolean;
  /** True when a conversion or pack count is a guess rather than printed. */
  assumed?: boolean;
  note?: string;
  packs: Pack[];
}

export interface BasketLine {
  key: string;
  unit: BaseUnit;
  need: number;
  packs: { pack: Pack; count: number }[];
  pence: number;
  cardPence: number;
  leftover: number;
  /** Cost of only the amount cooked. Never use this as the till price. */
  usedPence: number;
  keeps: boolean;
  assumed: boolean;
  estimate?: PricedIngredient["estimate"];
  sold?: string;
  perItem?: number;
  standard?: Quality;
  unmet?: Quality;
}

export type UnpricedReason = "unknown ingredient" | "unknown quantity" | "no price";

export interface Basket {
  lines: BasketLine[];
  /** Left out of every total, so the totals are too low while this has entries. */
  unpriced: { name: string; qty: string; reason: UnpricedReason }[];
  pence: number;
  /** The same basket with a loyalty card. */
  cardPence: number;
  /** The part of `pence` spent on things that keep. */
  keepsPence: number;
  usedPence: number;
}

/** The card's own amount for 2, 3 or 4 when it has one, otherwise scaled. */
export function basketQty(item: Ingredient, servings: number, recipeServings = 2): string {
  const printed =
    recipeServings === 2 &&
    (servings === 2 || (servings === 3 && item.qty3) || (servings === 4 && item.qty4));
  return printed
    ? qtyForServings(item, servings as 2 | 3 | 4)
    : scaledQtyForServings(item.qty2, recipeServings, servings);
}

const SPOONS_ML: Record<string, number> = { tsp: 5, tbsp: 15 };

/** Amount in the ingredient's base unit, or null when it can't be worked out. */
export function toBaseUnits(qty: string, ingredient: PricedIngredient): number | null {
  const parsed = parseLeadingNumber(qty);
  if (!parsed || !(parsed.value > 0)) return null;
  const word = parsed.rest.toLowerCase().replace(/\.$/, "");
  const convert = ingredient.convert ?? {};
  for (const unit of [word, word.replace(/s$/, ""), word.replace(/es$/, "")]) {
    if (Object.hasOwn(convert, unit)) return parsed.value * convert[unit];
  }
  const { gramsEach } = ingredient;
  if (word === "") {
    if (ingredient.unit === "each") return parsed.value;
    return gramsEach ? parsed.value * gramsEach : null;
  }
  if (ingredient.unit === "each" && gramsEach) {
    if (word === "g") return parsed.value / gramsEach;
    if (word === "kg") return (parsed.value * 1000) / gramsEach;
  }
  // Cream, yoghurt and sauces: close enough to a gram per ml.
  if (word === "ml" && ingredient.unit === "g") return parsed.value;
  if (word === ingredient.unit) return parsed.value;
  if (word === "kg" && ingredient.unit === "g") return parsed.value * 1000;
  if (word === "l" && ingredient.unit === "ml") return parsed.value * 1000;
  if (ingredient.unit === "ml" && Object.hasOwn(SPOONS_ML, word)) {
    return parsed.value * SPOONS_ML[word];
  }
  return null;
}

/** The cheapest mix of whole packs that covers the need; fewest packs on a tie. */
export function cheapestPacks(
  need: number,
  packs: readonly Pack[],
): { pack: Pack; count: number }[] | null {
  const usable = packs.filter((pack) => pack.size > 0 && pack.pence >= 0);
  if (!usable.length || !(need > 0)) return null;
  // Rounding first stops float dust (0.1 * 30) from buying an extra pack.
  const target = Math.ceil(Math.round(need * 1000) / 1000);
  type Best = { pence: number; count: number; pack: Pack | null; from: number };
  const best: Best[] = [{ pence: 0, count: 0, pack: null, from: 0 }];
  for (let amount = 1; amount <= target; amount++) {
    let choice: Best | null = null;
    for (const pack of usable) {
      const from = Math.max(0, Math.ceil(amount - pack.size));
      // A pack smaller than one unit can't make progress on its own.
      if (from >= amount) continue;
      const pence = best[from].pence + pack.pence;
      const count = best[from].count + 1;
      if (!choice || pence < choice.pence || (pence === choice.pence && count < choice.count)) {
        choice = { pence, count, pack, from };
      }
    }
    if (!choice) return null;
    best.push(choice);
  }
  const counts = new Map<Pack, number>();
  for (let at = target; at > 0; at = best[at].from) {
    const pack = best[at].pack!;
    counts.set(pack, (counts.get(pack) ?? 0) + 1);
  }
  return [...counts].map(([pack, count]) => ({ pack, count }));
}

/** The planner prices thousands of baskets from the same few pack lists. */
const chosen = new WeakMap<readonly Pack[], Map<number, ReturnType<typeof cheapestPacks>>>();

function choosePacks(need: number, packs: readonly Pack[]) {
  let known = chosen.get(packs);
  if (!known) chosen.set(packs, (known = new Map()));
  if (!known.has(need)) known.set(need, cheapestPacks(need, packs));
  return known.get(need)!;
}

/** Merge what the recipes need, then price it as whole packs. */
export function priceBasket(
  items: readonly { name: string; qty: string }[],
  ingredients: readonly PricedIngredient[],
): Basket {
  const byName = new Map<string, PricedIngredient>();
  for (const ingredient of ingredients) {
    for (const name of [ingredient.key, ...(ingredient.aliases ?? [])]) {
      byName.set(name.trim().toLowerCase(), ingredient);
    }
  }

  const unpriced: Basket["unpriced"] = [];
  const needs = new Map<PricedIngredient, number>();
  for (const { name, qty } of items) {
    const ingredient = byName.get(name.trim().toLowerCase());
    if (!ingredient) {
      unpriced.push({ name, qty, reason: "unknown ingredient" });
      continue;
    }
    if (!ingredient.packs.length) {
      unpriced.push({ name, qty, reason: "no price" });
      continue;
    }
    const amount = toBaseUnits(qty, ingredient);
    if (amount === null) {
      unpriced.push({ name, qty, reason: "unknown quantity" });
      continue;
    }
    needs.set(ingredient, (needs.get(ingredient) ?? 0) + amount);
  }

  const lines: BasketLine[] = [];
  for (const [ingredient, need] of needs) {
    const packs = choosePacks(need, ingredient.packs);
    if (!packs) {
      unpriced.push({ name: ingredient.key, qty: String(need), reason: "no price" });
      continue;
    }
    const pence = packs.reduce((sum, { pack, count }) => sum + pack.pence * count, 0);
    const bought = packs.reduce((sum, { pack, count }) => sum + pack.size * count, 0);
    lines.push({
      key: ingredient.key,
      unit: ingredient.unit,
      need,
      packs,
      pence,
      cardPence: packs.reduce((sum, { pack, count }) => sum + (pack.cardPence ?? pack.pence) * count, 0),
      leftover: Math.max(0, bought - need),
      usedPence: (pence * Math.min(need, bought)) / bought,
      keeps: ingredient.keeps,
      assumed: ingredient.assumed ?? false,
      ...(ingredient.sold ? { sold: ingredient.sold, perItem: ingredient.perItem ?? 1 } : {}),
      ...(ingredient.standard ? { standard: ingredient.standard } : {}),
      ...(ingredient.unmet ? { unmet: ingredient.unmet } : {}),
      ...(ingredient.estimate ? { estimate: ingredient.estimate } : {}),
    });
  }

  const sum = (pick: (line: BasketLine) => number) => lines.reduce((n, line) => n + pick(line), 0);
  return {
    lines,
    unpriced,
    pence: sum((line) => line.pence),
    cardPence: sum((line) => line.cardPence),
    keepsPence: sum((line) => (line.keeps ? line.pence : 0)),
    usedPence: Math.round(sum((line) => line.usedPence)),
  };
}
