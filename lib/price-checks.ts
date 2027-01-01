import type { BaseUnit, Basket, Pack, PricedIngredient, Quality } from "./basket";

/** What the household paid for a pack, set against the price it was shown. */
export interface PriceCheck {
  /** A ShopId: Lidl keeps its own, though it borrows Aldi's online prices. */
  shop: string;
  item: string;
  pack: string;
  size: number;
  pence: number;
  /** What the app would have shown for a pack this size, before any learning. */
  shown: number;
  /** True when `shown` wasn't that shop's own price. */
  guess: boolean;
  /** The pack this was bought in place of, which is then no longer suggested. */
  insteadOf: string | null;
  /** Set when it was bought as the free range or organic version. */
  standard: Quality | null;
  at: string;
}

/** After this a paid price may have been an offer, so the online one is used. */
const PAID_LASTS_DAYS = 60;

/** Fewer checked guesses than this say nothing about the rest. */
const ENOUGH_GUESSES = 3;

/**
 * How far out a shop's guesses have been, from those checked: 1.1 means things
 * cost a tenth more. Leans towards 1 until there are plenty to go on.
 */
export function guessFactor(checks: readonly PriceCheck[], shop: string): number {
  const ratios = checks
    .filter((check) => check.shop === shop && check.guess && check.shown > 0)
    .map(({ pence, shown }) => Math.min(2, Math.max(0.5, pence / shown)))
    .sort((a, b) => a - b);
  const n = ratios.length;
  if (n < ENOUGH_GUESSES) return 1;
  const middle = (ratios[(n - 1) >> 1] + ratios[n >> 1]) / 2;
  return middle ** (n / (n + 5));
}

/**
 * The shop's prices with what the household has taught it on top.
 * - A paid price stands in for a guess for good. Against the shop's own online
 *   price it holds until that price moves, or it gets old.
 * - Something bought instead takes the place of what was suggested.
 * - Guesses nobody has checked move by as much as the checked ones were out.
 */
export function applyChecks(
  list: readonly PricedIngredient[],
  checks: readonly PriceCheck[],
  shop: string,
  { borrowed = false, now = Date.now() }: { borrowed?: boolean; now?: number } = {},
): PricedIngredient[] {
  const byItem = new Map<string, PriceCheck[]>();
  for (const check of checks) {
    if (check.shop === shop) byItem.set(check.item, [...(byItem.get(check.item) ?? []), check]);
  }
  const factor = guessFactor(checks, shop);
  if (!byItem.size) return [...list];
  return list.map((ingredient) => {
    const guessed = borrowed || Boolean(ingredient.estimate);
    // What organic chicken cost says nothing about ordinary chicken, or the reverse.
    const mine = (byItem.get(ingredient.key) ?? [])
      .filter((check) => check.standard === (ingredient.standard ?? null))
      .sort((a, b) => a.at.localeCompare(b.at));

    const replaced = new Set<string>();
    for (const { pack, insteadOf } of mine) {
      if (insteadOf) replaced.add(insteadOf);
      if (insteadOf !== pack) replaced.delete(pack);
    }
    const own = mine
      .filter((check) => check.insteadOf && (check.insteadOf === check.pack || !replaced.has(check.pack)))
      .map((check): Pack => ({ name: check.pack, size: check.size, pence: check.pence, checkedAt: check.at }));

    let known = own.length > 0;
    const packs = ingredient.packs
      .filter(({ name }) => !replaced.has(name))
      .map((pack): Pack => {
        const check = mine.find(({ pack: name, size }) => name === pack.name && size === pack.size);
        const holds =
          check && (guessed || (check.shown === pack.pence && now - +new Date(check.at) <= PAID_LASTS_DAYS * 86_400_000));
        if (!holds) return guessed && factor !== 1 ? { ...pack, pence: Math.max(1, Math.round(pack.pence * factor)) } : pack;
        known = true;
        const { cardPence, ...rest } = pack;
        return {
          ...rest,
          pence: check.pence,
          ...(cardPence && cardPence < check.pence ? { cardPence } : {}),
          checkedAt: check.at,
        };
      });
    // What they really buy beats a cheaper pack they have never picked up.
    const next = own.length ? [...own, ...packs.filter(({ checkedAt }) => checkedAt)] : packs;
    if (!next.length) return ingredient;
    const { estimate, ...rest } = ingredient;
    return { ...rest, packs: next, ...(estimate && !known ? { estimate } : {}) };
  });
}

/** One thing on the shopping trip, as it was priced when the list was made. */
export interface ShoppedLine {
  item: string;
  pack: string;
  size: number;
  count: number;
  /** For one pack. */
  pence: number;
  cardPence?: number;
  /** What the price stands on before the household's own, per pack. */
  online: number;
  estimate: boolean;
  /** True when `online` wasn't this shop's own price. Missing in older copies. */
  guess?: boolean;
  /** How the size is counted. Missing in older copies. */
  unit?: BaseUnit;
  sold?: string;
  perItem?: number;
  /** Set when it was the free range or organic version. */
  standard?: Quality;
}

/** Bought in place of what was suggested. */
export interface Swap {
  name: string;
  /** What one pack holds, in the ingredient's own unit. */
  size: number;
  count: number;
}

/** Guesses first: they are the likeliest to be wrong. */
export function shoppedLines(
  basket: Basket,
  online: readonly PricedIngredient[],
  borrowed = false,
): ShoppedLine[] {
  const base = new Map(online.map((ingredient) => [ingredient.key, ingredient]));
  return basket.lines
    .flatMap((line) => {
      const source = base.get(line.key);
      const guess = borrowed || Boolean(source?.estimate);
      return line.packs.map(({ pack, count }): ShoppedLine => {
        const same = source?.packs.find(({ name, size }) => name === pack.name && size === pack.size);
        // For a product only the household knows, the guess it replaced, scaled to its size.
        const first = guess ? source?.packs[0] : undefined;
        return {
          item: line.key,
          pack: pack.name,
          size: pack.size,
          count,
          pence: pack.pence,
          ...(pack.cardPence ? { cardPence: pack.cardPence } : {}),
          online: same?.pence ?? (first ? Math.max(1, Math.round((first.pence / first.size) * pack.size)) : pack.pence),
          estimate: Boolean(line.estimate),
          guess,
          unit: line.unit,
          ...(line.sold ? { sold: line.sold, perItem: line.perItem ?? 1 } : {}),
          ...(line.standard ? { standard: line.standard } : {}),
        };
      });
    })
    .sort((a, b) => Number(b.estimate) - Number(a.estimate));
}

/** Total shown for a line before anyone changes it. */
export const expectedPence = (line: ShoppedLine, usedCard: boolean) =>
  (usedCard ? (line.cardPence ?? line.pence) : line.pence) * line.count;

/** What to remember. `paid` holds changed line totals, or null for "didn't buy it". */
export function checksFrom(
  shop: string,
  lines: readonly ShoppedLine[],
  paid: Readonly<Record<number, number | null>>,
  usedCard: boolean,
  swaps: Readonly<Record<number, Swap>> = {},
): Omit<PriceCheck, "at">[] {
  return lines.flatMap((line, i) => {
    const total = paid[i] === undefined ? expectedPence(line, usedCard) : paid[i];
    if (!total) return [];
    const swap = swaps[i];
    const each = Math.max(1, Math.round(total / (swap ?? line).count));
    return [
      {
        shop,
        item: line.item,
        pack: swap?.name ?? line.pack,
        size: swap?.size ?? line.size,
        // Paying the card price confirms the shelf price; it doesn't change it.
        pence: !swap && each === line.cardPence ? line.pence : each,
        shown: swap ? Math.max(1, Math.round((line.online / line.size) * swap.size)) : line.online,
        guess: line.guess ?? line.estimate,
        insteadOf: swap ? line.pack : null,
        standard: line.standard ?? null,
      },
    ];
  });
}

/** Pounds as typed ("1.45", "£2", ".80") in pence, or null. */
export function parsePence(text: string): number | null {
  const clean = text.replace(/[£\s]/g, "").replace(",", ".");
  if (!/^\d+(\.\d{0,2})?$|^\.\d{1,2}$/.test(clean)) return null;
  const pence = Math.round(Number(clean) * 100);
  return pence > 0 && pence <= 100_000 ? pence : null;
}
