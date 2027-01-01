import type { Basket, Pack, PricedIngredient, Quality } from "./basket";
import { meets } from "./standards";

/** What the household paid for a pack, set against the price it was shown. */
export interface PriceCheck {
  /** A ShopId: Lidl keeps its own, though it borrows Aldi's online prices. */
  shop: string;
  item: string;
  pack: string;
  size: number;
  pence: number;
  /** The price shown at the time. */
  shown: number;
  at: string;
}

/** After this a paid price may have been an offer, so the online one is used. */
const PAID_LASTS_DAYS = 60;

/**
 * The shop's prices with the household's own on top. A paid price stands in
 * for an estimate for good. Against a real online price it holds until that
 * price moves, or it gets old.
 */
export function applyChecks(
  list: readonly PricedIngredient[],
  checks: readonly PriceCheck[],
  shop: string,
  now = Date.now(),
): PricedIngredient[] {
  const byItem = new Map<string, PriceCheck[]>();
  for (const check of checks) {
    if (check.shop === shop) byItem.set(check.item, [...(byItem.get(check.item) ?? []), check]);
  }
  return list.map((ingredient) => {
    const { standard } = ingredient;
    // What organic chicken cost says nothing about ordinary chicken, or the reverse.
    const mine = byItem
      .get(ingredient.key)
      ?.filter(({ pack }) => !ingredient.estimate || (standard ? meets(pack, standard) : !meets(pack, "free_range")));
    if (!mine?.length) return ingredient;
    if (ingredient.estimate) {
      const newest = mine.reduce((a, b) => (a.at > b.at ? a : b));
      const { estimate: _, ...rest } = ingredient;
      return {
        ...rest,
        packs: [{ name: newest.pack, size: newest.size, pence: newest.pence, checkedAt: newest.at }],
      };
    }
    const packs = ingredient.packs.map((pack): Pack => {
      const check = mine.find(({ pack: name, size }) => name === pack.name && size === pack.size);
      if (!check || check.shown !== pack.pence) return pack;
      if (now - +new Date(check.at) > PAID_LASTS_DAYS * 86_400_000) return pack;
      const { cardPence, ...rest } = pack;
      return {
        ...rest,
        pence: check.pence,
        ...(cardPence && cardPence < check.pence ? { cardPence } : {}),
        checkedAt: check.at,
      };
    });
    return { ...ingredient, packs };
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
  /** Set when it was the free range or organic version. */
  standard?: Quality;
}

/** Guesses first: they are the likeliest to be wrong. */
export function shoppedLines(basket: Basket, online: readonly PricedIngredient[]): ShoppedLine[] {
  const base = new Map(online.map((ingredient) => [ingredient.key, ingredient]));
  return basket.lines
    .flatMap((line) =>
      line.packs.map(({ pack, count }) => ({
        item: line.key,
        pack: pack.name,
        size: pack.size,
        count,
        pence: pack.pence,
        ...(pack.cardPence ? { cardPence: pack.cardPence } : {}),
        online:
          base.get(line.key)?.packs.find(({ name, size }) => name === pack.name && size === pack.size)?.pence ??
          pack.pence,
        estimate: Boolean(line.estimate),
        ...(line.standard ? { standard: line.standard } : {}),
      })),
    )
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
): Omit<PriceCheck, "at">[] {
  return lines.flatMap((line, i) => {
    const total = paid[i] === undefined ? expectedPence(line, usedCard) : paid[i];
    if (!total) return [];
    const each = Math.max(1, Math.round(total / line.count));
    return [
      {
        shop,
        item: line.item,
        pack: line.pack,
        size: line.size,
        // Paying the card price confirms the shelf price; it doesn't change it.
        pence: each === line.cardPence ? line.pence : each,
        shown: line.online,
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
