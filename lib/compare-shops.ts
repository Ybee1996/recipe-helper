import { planBasket, type PlanItem } from "./planner";
import { SHOPS, shopPrices, type PriceSnapshot, type ShopId } from "./prices";
import type { Standard } from "./standards";

export interface ShopTotal {
  id: ShopId;
  label: string;
  card: string | null;
  pence: number;
  cardPence: number;
  /** The part of `pence` that isn't this shop's own price. */
  estimatedPence: number;
  /** True when the shop borrows another's prices, so its total proves little. */
  borrowed: boolean;
}

/** The same shopping at every shop, cheapest first. */
export function compareShops(
  items: readonly PlanItem[],
  snapshot: PriceSnapshot | null,
  { withCards = false, standards = [] }: { withCards?: boolean; standards?: readonly Standard[] } = {},
): ShopTotal[] {
  return SHOPS.flatMap(({ id, label, card, prices }) => {
    const priced = shopPrices(snapshot, id, standards);
    if (!priced) return [];
    const basket = planBasket(items, priced.prices);
    return [
      {
        id,
        label,
        card,
        pence: basket.pence,
        cardPence: basket.cardPence,
        estimatedPence: basket.lines.reduce((sum, line) => sum + (line.estimate ? line.pence : 0), 0),
        borrowed: id !== prices,
      },
    ];
  }).sort((a, b) => totalFor(a, withCards) - totalFor(b, withCards));
}

export const totalFor = (shop: ShopTotal, withCards: boolean) => (withCards ? shop.cardPence : shop.pence);

/** Most of the total is other shops' prices, as at a shop listing little organic food. */
export const mostlyGuessed = ({ pence, estimatedPence }: ShopTotal) => estimatedPence > pence / 2;

/**
 * The cheapest shop with enough prices of its own, and whether the estimates in the
 * closest pair are small enough to trust the order.
 */
export function cheapestShop(totals: readonly ShopTotal[], withCards = false): { shop: ShopTotal; sure: boolean } | null {
  const [first, second] = totals.filter((shop) => !shop.borrowed && !mostlyGuessed(shop));
  if (!first) return null;
  const gap = second ? totalFor(second, withCards) - totalFor(first, withCards) : 0;
  return { shop: first, sure: gap > Math.max(first.estimatedPence, second?.estimatedPence ?? 0) };
}
