import assert from "node:assert/strict";
import { test } from "node:test";
import { priceBasket, type PricedIngredient } from "./basket";
import { priceList } from "./price-catalogue";
import { applyChecks, checksFrom, guessFactor, shoppedLines, type PriceCheck } from "./price-checks";

const list: PricedIngredient[] = [
  { key: "Penne", unit: "g", keeps: true, packs: [{ name: "Value Penne 500g", size: 500, pence: 40 }, { name: "Value Penne 1kg", size: 1000, pence: 75 }] },
  ...["Dill", "Sage", "Mint", "Basil"].map((key): PricedIngredient => ({
    key, unit: "g", keeps: false, estimate: "typical price", packs: [{ name: key, size: 20, pence: 100 }],
  })),
];
const at = (day: number) => `2027-01-0${day}T12:00:00Z`;
const now = Date.parse(at(9));
const shop = (checks: PriceCheck[], name = "tesco", borrowed = false) => applyChecks(list, checks, name, { borrowed, now });
const buy = (from: PricedIngredient[], key: string, qty: string, paid: Record<number, number>, swaps = {}, day = 1): PriceCheck[] =>
  checksFrom("tesco", shoppedLines(priceBasket([{ name: key, qty }], from), list), paid, false, swaps).map((c) => ({ ...c, at: at(day) }));

test("what you really bought is suggested from then on", () => {
  const checks = buy(list, "Penne", "400g", { 0: 300 }, { 0: { name: "Barilla Penne", size: 500, count: 2 } });
  assert.deepEqual([checks[0].pack, checks[0].pence, checks[0].insteadOf], ["Barilla Penne", 150, "Value Penne 500g"]);
  const after = shop(checks);
  const basket = priceBasket([{ name: "Penne", qty: "400g" }], after);
  assert.deepEqual([basket.lines[0].packs[0].pack.name, basket.pence], ["Barilla Penne", 150], "not the cheaper pack");
  // Confirming it next time keeps it, as the database keeps insteadOf.
  const [again] = buy(after, "Penne", "400g", {}, {}, 2);
  assert.deepEqual([again.pack, again.pence, again.guess], ["Barilla Penne", 150, false]);
  assert.equal(applyChecks(list, checks, "aldi", { now })[0].packs[0].pence, 40, "other shops are untouched");
});

test("the same name in another size works too", () => {
  const after = shop(buy(list, "Dill", "10g", { 0: 90 }, { 0: { name: "Dill", size: 30, count: 1 } }));
  assert.deepEqual(after[1].packs.map(({ size, pence }) => [size, pence]), [[30, 90]]);
  assert.equal(after[1].estimate, undefined);
});

test("checked guesses correct the ones nobody has checked", () => {
  const three = ["Dill", "Sage", "Mint"].flatMap((key) => buy(list, key, "10g", { 0: 130 }));
  assert.equal(guessFactor(three.slice(0, 2), "tesco"), 1, "two is too few");
  const factor = guessFactor(three, "tesco");
  assert.ok(factor > 1.05 && factor < 1.3, String(factor));
  const after = shop(three);
  const basil = after.find(({ key }) => key === "Basil")!;
  assert.deepEqual([basil.packs[0].pence, basil.estimate], [Math.round(100 * factor), "typical price"]);
  assert.equal(after[0].packs[0].pence, 40, "a real online price doesn't move");
  assert.ok(applyChecks(list, three.map((c) => ({ ...c, shop: "lidl" })), "lidl", { borrowed: true, now })[0].packs[0].pence > 40, "a borrowed one does");
});

test("checking a learned price again still measures it against the first guess", () => {
  const first = ["Dill", "Sage", "Mint"].flatMap((key) => buy(list, key, "10g", { 0: 130 }));
  const [again] = buy(shop(first), "Basil", "10g", {}, {}, 2);
  assert.equal(again.shown, 100);
  const [dill] = buy(shop(first), "Dill", "10g", {}, {}, 2);
  assert.deepEqual([dill.pence, dill.shown, dill.guess], [130, 100, true]);
});

test("an organic product isn't taken for the ordinary price", () => {
  const lemons = (shopName: "sainsburys" | "aldi") =>
    priceList(shopName, [
      { id: "1", shop: "sainsburys", name: "Sainsbury's Lemons Unwaxed, SO Organic x3", pence: 195, count: 3 },
      { id: "2", shop: "aldi", name: "Lemons 4 Pack", pence: 89, count: 4 },
    ]).find(({ key }) => key === "Lemon")!;
  assert.deepEqual([lemons("sainsburys").packs[0].pence, lemons("sainsburys").estimate], [89, "other shops"]);
  assert.equal(lemons("sainsburys").better!.organic!.packs[0].pence, 195);
});
