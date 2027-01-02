import assert from "node:assert/strict";
import { test } from "node:test";
import { catalogueKey, isStaple, isTapWater, priceList } from "./price-catalogue";
import type { ShopProduct } from "./price-source";

const product = (name: string, pence: number, extra: Partial<ShopProduct> = {}): ShopProduct => ({
  id: name,
  shop: "sainsburys",
  name,
  pence,
  ...extra,
});
const find = (key: string, products: ShopProduct[], shop: ShopProduct["shop"] = "sainsburys") =>
  priceList(shop, products).find((item) => item.key === key)!;

test("butter, oil and the like are taken as already in", () => {
  for (const name of ["Unsalted Butter", "Olive Oil", "Vegetable Oil", "Salt", "Plain flour", "Sugar", "Soy Sauce", "Chicken Stock Paste", "Ground Cumin"]) {
    assert.equal(isStaple(name), true, name);
  }
  for (const name of ["Beef Mince", "Basmati Rice", "Bell Pepper", "Butternut Squash", "Peanut butter", "Coconut Milk"]) {
    assert.equal(isStaple(name), false, name);
  }
  assert.equal(isTapWater("Water for the Rice"), true);
});

test("store-cupboard items are named exactly, not lumped together", () => {
  assert.equal(catalogueKey("Ground Cumin"), "Ground cumin");
  assert.equal(catalogueKey("Mustard Seeds"), "Mustard seeds");
  assert.equal(catalogueKey("Beef Stock Paste"), "Beef stock");
  assert.equal(catalogueKey("Chicken Stock Paste"), "Chicken stock");
  assert.equal(catalogueKey("Cider Vinegar"), "Cider vinegar");
  assert.equal(catalogueKey("Dried Thyme"), "Thyme, dried");
  assert.equal(isStaple("Thyme"), false);
});

test("different names for one ingredient merge", () => {
  assert.equal(catalogueKey("2 onions, finely chopped".slice(2)), "Onion");
  assert.equal(catalogueKey("Large onions"), "Onion");
  assert.equal(catalogueKey("Diced Chicken Thigh"), catalogueKey("chicken thighs"));
  assert.equal(catalogueKey("Finely Chopped Tomatoes"), "Chopped tomatoes");
  assert.equal(catalogueKey("Medium Tomato"), "Tomatoes");
  assert.equal(catalogueKey("Dragon fruit"), "Dragon fruit");
});

test("lookalike products don't match", () => {
  const mince = find("Beef mince", [
    product("Beef Mince 500g", 350, { grams: 500 }),
    product("Beef Mince & Onion Pie 500g", 100, { grams: 500 }),
  ]);
  assert.deepEqual(mince.packs.map((pack) => pack.pence), [350]);
});

test("loose veg is priced one at a time, not by the kilo", () => {
  const [pack] = find("Onion", [product("Onions Loose", 95, { grams: 1000 })]).packs;
  assert.deepEqual([pack.size, pack.pence], [1, 14]);
});

test("a garlic bulb is ten cloves, and a tin is a tin", () => {
  assert.equal(find("Garlic", [product("Garlic x4", 87, { count: 4 })]).packs[0].size, 40);
  const chickpeas = [product("Chickpeas 400g", 45, { grams: 400 }), product("Chickpeas 240g", 41, { grams: 240 })];
  assert.equal(find("Chickpeas", chickpeas).packs[0].size, 1);
});

test("a shop without a price gets one marked as an estimate", () => {
  const list = [product("Passata 500g", 60, { grams: 500 })];
  assert.equal(find("Passata", list).estimate, undefined);
  assert.equal(find("Passata", list, "aldi").estimate, "other shops");
  assert.equal(find("Paneer", list).estimate, "typical price");
  assert.deepEqual(find("Butter", list).packs, []);
});
