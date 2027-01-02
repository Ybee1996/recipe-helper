import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cheapestPacks,
  priceBasket,
  basketQty,
  toBaseUnits,
  type PricedIngredient,
} from "./basket";
import { scaleQuantity } from "./scale-qty";

const mince: PricedIngredient = {
  key: "beef mince",
  unit: "g",
  keeps: false,
  packs: [
    { name: "500g", size: 500, pence: 519 },
    { name: "750g", size: 750, pence: 770 },
  ],
};
const garlic: PricedIngredient = {
  key: "garlic",
  aliases: ["Garlic Clove"],
  unit: "each",
  keeps: false,
  packs: [{ name: "x4", size: 40, pence: 87 }],
};
const puree: PricedIngredient = {
  key: "tomato puree",
  unit: "g",
  keeps: true,
  convert: { sachet: 30 },
  packs: [{ name: "200g", size: 200, pence: 65 }],
};
const all = [mince, garlic, puree];

test("quantities convert to base units, fractions included", () => {
  assert.equal(toBaseUnits("240g", mince), 240);
  assert.equal(toBaseUnits("1.5 kg", mince), 1500);
  assert.equal(toBaseUnits("2 sachets", puree), 60);
  assert.equal(toBaseUnits("1½ sachets", puree), 45);
  assert.equal(toBaseUnits("1 1/2 sachets", puree), 45);
  assert.equal(toBaseUnits("1/2", garlic), 0.5);
});

test("quantities that can't be converted are not guessed", () => {
  assert.equal(toBaseUnits("1 sachet", mince), null);
  assert.equal(toBaseUnits("2", mince), null);
  assert.equal(toBaseUnits("a pinch", puree), null);
  assert.equal(toBaseUnits("", puree), null);
});

test("picks the cheapest mix of packs, not the closest size", () => {
  const counts = (need: number) =>
    cheapestPacks(need, mince.packs)!.map(({ pack, count }) => `${count}x${pack.name}`).sort();
  assert.deepEqual(counts(480), ["1x500g"]);
  assert.deepEqual(counts(720), ["1x750g"]);
  assert.deepEqual(counts(1250), ["1x500g", "1x750g"]);
  const deal = [{ name: "small", size: 100, pence: 200 }, { name: "big", size: 400, pence: 150 }];
  assert.equal(cheapestPacks(50, deal)![0].pack.name, "big");
});

test("an exact fit doesn't buy an extra pack", () => {
  const cubes = [{ name: "3 cubes", size: 3, pence: 100 }];
  assert.equal(cheapestPacks(0.1 * 3 * 10, cubes)![0].count, 1);
  assert.equal(cheapestPacks(3.5, cubes)![0].count, 2);
});

test("merges the same ingredient across recipes before buying packs", () => {
  const basket = priceBasket(
    [
      { name: "Beef Mince", qty: "240g" },
      { name: "Garlic Clove", qty: "2" },
      { name: "Beef Mince", qty: "240g" },
      { name: "garlic", qty: "1" },
      { name: "Tomato Puree", qty: "1 sachet" },
    ],
    all,
  );
  assert.equal(basket.lines.length, 3);
  assert.equal(basket.pence, 519 + 87 + 65);
  assert.equal(basket.keepsPence, 65);
  assert.equal(basket.lines[0].leftover, 20);
  assert.ok(basket.usedPence < basket.pence);
});

test("anything unpriced is reported, never counted as free in silence", () => {
  const basket = priceBasket(
    [
      { name: "Ciabatta", qty: "1" },
      { name: "Beef Mince", qty: "1 sachet" },
      { name: "Naan", qty: "2" },
    ],
    [...all, { key: "naan", unit: "each", keeps: false, packs: [] }],
  );
  assert.equal(basket.pence, 0);
  assert.deepEqual(
    basket.unpriced.map((item) => item.reason),
    ["unknown ingredient", "unknown quantity", "no price"],
  );
});

test("uses the card's own amounts for 3 and 4, and scales beyond", () => {
  const item = { name: "Peas", qty2: "120g", qty3: "200g", qty4: "240g" };
  assert.equal(basketQty(item, 2), "120g");
  assert.equal(basketQty(item, 3), "200g");
  assert.equal(toBaseUnits(basketQty(item, 6), { ...puree, convert: {} }), 360);
});

test("scaling reads 1½ written without a space", () => {
  assert.equal(scaleQuantity("1½ sachets", 2), "3 sachets");
});
