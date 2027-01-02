import assert from "node:assert/strict";
import { test } from "node:test";
import { aisleFor } from "./aisles";
import { applyChecks } from "./price-checks";
import { priceList } from "./price-catalogue";
import type { PriceShop, ShopProduct } from "./price-source";
import { NEW_PLAN, choicesKey, parsePlan } from "./saved-plan";
import { applyStandards, meets, type Standard } from "./standards";

let id = 0;
const sells = (shop: PriceShop, name: string, pence: number, size: Partial<ShopProduct>): ShopProduct => ({
  id: String(id++), shop, name, pence, ...size,
});
const products = [
  sells("sainsburys", "Sainsbury's British Chicken Breast 400g", 350, { grams: 400 }),
  sells("sainsburys", "Sainsbury's British Free Range Chicken Breast 400g", 800, { grams: 400 }),
  sells("aldi", "Chicken Breast 400g", 300, { grams: 400 }),
  sells("sainsburys", "Sainsbury's Carrots 1kg", 70, { grams: 1000 }),
  sells("sainsburys", "Sainsbury's Carrots, SO Organic 700g", 130, { grams: 700 }),
  sells("waitrose", "Duchy Organic Peppers", 225, {}),
  sells("waitrose", "Duchy Organic Salad Onions Bunch", 130, {}),
  sells("sainsburys", "Sainsbury's Green Beans 200g", 120, { grams: 200 }),
];
const item = (shop: PriceShop, key: string, standards: Standard[]) =>
  applyStandards(priceList(shop, products), standards).find((i) => i.key === key)!;

test("reads the label, and counts organic meat as free range", () => {
  assert.equal(meets("British Blacktail FR Medium Eggs", "free_range"), true);
  assert.equal(meets("Duchy Organic Chicken", "free_range"), true);
  assert.equal(meets("British Barn Eggs", "free_range"), false);
  assert.equal(meets("Inorganic something", "organic"), false);
});

test("uses the version asked for, only for the foods asked about", () => {
  assert.equal(item("sainsburys", "Chicken breast", []).packs[0].pence, 350);
  const chicken = item("sainsburys", "Chicken breast", ["free_range"]);
  assert.deepEqual([chicken.packs.map((p) => p.pence), chicken.standard, chicken.estimate], [[800], "free_range", undefined]);
  assert.equal(item("sainsburys", "Carrots", ["free_range", "organic_animal"]).packs[0].pence, 70);
  assert.equal(item("sainsburys", "Carrots", ["organic_veg"]).packs[0].pence, 130);
});

test("a shop that lists none gets another's price, never the ordinary one", () => {
  const chicken = item("aldi", "Chicken breast", ["free_range"]);
  assert.deepEqual([chicken.packs[0].pence, chicken.estimate, chicken.packs[0].name], [800, "other shops", "Free range chicken breast"]);
});

test("says when no shop lists one, and uses free range in place of organic", () => {
  const beans = item("sainsburys", "Green beans", ["organic_veg"]);
  assert.deepEqual([beans.unmet, beans.standard, beans.packs[0].pence], ["organic", undefined, 120]);
  const chicken = item("sainsburys", "Chicken breast", ["organic_animal"]);
  assert.deepEqual([chicken.unmet, chicken.standard, chicken.packs[0].pence], ["organic", "free_range", 800]);
});

test("a pack that doesn't say how many it holds isn't priced as one", () => {
  assert.equal(item("waitrose", "Mixed peppers", ["organic_veg"]).standard, undefined);
  assert.equal(item("waitrose", "Spring onion", ["organic_veg"]).packs[0].size, 8);
});

test("a price paid for one version isn't used for the other", () => {
  const paid = { shop: "aldi", item: "Chicken breast", pack: "Free range chicken breast", size: 400, pence: 700, shown: 800, guess: true, insteadOf: null, standard: "free_range" as const, at: "2027-01-01T00:00:00Z" };
  const at = (standards: Standard[], list = products) =>
    applyChecks(applyStandards(priceList("aldi", list), standards), [paid], "aldi").find((i) => i.key === "Chicken breast")!.packs[0].pence;
  assert.equal(at(["free_range"]), 700);
  const noAldi = products.filter((p) => p.shop !== "aldi");
  assert.equal(at([], noAldi), 350, "an estimate for ordinary chicken");
});

test("plans saved before this existed aren't picked again", () => {
  const old = parsePlan(JSON.stringify({ rules: { ...NEW_PLAN.rules, standards: undefined } }));
  assert.deepEqual(old.rules.standards, []);
  assert.equal(choicesKey(old).includes("standards"), false);
  assert.notEqual(choicesKey({ rules: { ...old.rules, standards: ["free_range"] } }), choicesKey(old));
});

test("the longer names still find their aisle", () => {
  for (const name of ["Chicken breast", "Eggs", "Carrots", "Natural yoghurt"]) {
    assert.equal(aisleFor(`Organic ${name.toLowerCase()}`, {}, []), aisleFor(name, {}, []));
  }
  assert.equal(aisleFor("Organic carrots", { carrots: "frozen" }, []), "frozen");
});
