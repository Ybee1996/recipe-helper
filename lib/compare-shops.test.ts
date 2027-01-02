import assert from "node:assert/strict";
import { test } from "node:test";
import type { PricedIngredient } from "./basket";
import { cheapestShop, compareShops } from "./compare-shops";
import type { PriceSnapshot } from "./prices";

const at = (rice: number, dill: number, card?: number, estimate?: "typical price"): PricedIngredient[] => [
  { key: "Rice", unit: "g", keeps: true, packs: [{ name: "Rice", size: 500, pence: rice, ...(card ? { cardPence: card } : {}) }] },
  { key: "Dill", unit: "g", keeps: false, ...(estimate ? { estimate } : {}), packs: [{ name: "Dill", size: 20, pence: dill }] },
];
const snapshot = {
  updated: "2027-01-01T00:00:00Z",
  shops: {
    sainsburys: at(200, 60),
    aldi: at(150, 65, undefined, "typical price"),
    tesco: at(210, 60, 140),
    waitrose: at(300, 90),
  },
} as PriceSnapshot;
const item = (key: string, qty: string) => ({ key, uses: [{ qty, recipe: "x" }], staple: false, buy: true });
const items = [item("Rice", "400g"), item("Dill", "10g")];

test("prices the same shopping everywhere, cheapest first", () => {
  const totals = compareShops(items, snapshot);
  assert.deepEqual(
    totals.map(({ id, pence }) => [id, pence]),
    [["aldi", 215], ["lidl", 215], ["sainsburys", 260], ["tesco", 270], ["waitrose", 390]],
  );
  assert.equal(totals[0].estimatedPence, 65);
  assert.deepEqual(compareShops(items, null), []);
});

test("loyalty prices can change the order", () => {
  assert.equal(compareShops(items, snapshot, { withCards: true })[0].id, "tesco");
});

test("says when estimates could change which is cheapest", () => {
  const best = cheapestShop(compareShops(items, snapshot))!;
  assert.deepEqual([best.shop.id, best.sure], ["aldi", false], "45p apart, 65p estimated");
  const rice = cheapestShop(compareShops([items[0]], snapshot))!;
  assert.deepEqual([rice.shop.id, rice.sure], ["aldi", true]);
});

test("Lidl is never called cheapest on borrowed prices", () => {
  const paid = { ...snapshot, checks: [{ shop: "lidl", item: "Rice", pack: "Rice", size: 500, pence: 100, shown: 150, guess: true, insteadOf: null, standard: null, at: new Date().toISOString() }] };
  const totals = compareShops(items, paid);
  assert.equal(totals[0].id, "lidl");
  assert.equal(cheapestShop(totals)!.shop.id, "aldi");
});

test("a shop that is mostly guesswork isn't called the cheapest", () => {
  const shop = { card: null, borrowed: false, label: "" };
  const totals = [
    { ...shop, id: "aldi" as const, pence: 4000, cardPence: 4000, estimatedPence: 3500 },
    { ...shop, id: "sainsburys" as const, pence: 4600, cardPence: 4600, estimatedPence: 200 },
  ];
  assert.equal(cheapestShop(totals)?.shop.id, "sainsburys");
  assert.equal(cheapestShop(totals.slice(0, 1)), null);
});
