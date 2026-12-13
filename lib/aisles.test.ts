import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
  DEFAULT_AISLE_ORDER,
  aisleFor,
  aisleKey,
  classifyAisle,
  normalizeAisleOrder,
  type AisleId,
} from "./aisles";

const EXPECTED: Record<string, AisleId> = {
  // Everyday list items
  Bananas: "fruit-veg",
  "Red onions": "fruit-veg",
  Peppers: "fruit-veg",
  "Baby plum tomatoes": "fruit-veg",
  Potatoes: "fruit-veg",
  Coriander: "fruit-veg",
  Sourdough: "bakery",
  "Burger buns": "bakery",
  "Garlic bread": "bakery",
  "Beef mince": "meat-fish",
  "Chicken thighs": "meat-fish",
  "King prawns": "meat-fish",
  Salmon: "meat-fish",
  Milk: "dairy",
  "Semi skimmed milk": "dairy",
  Eggs: "bakery",
  "Free range eggs": "bakery",
  "Greek yoghurt": "dairy",
  "Crème fraîche": "dairy",
  "Goat's cheese": "dairy",
  Halloumi: "dairy",
  Pasta: "cupboard",
  "Basmati rice": "cupboard",
  "Chopped tomatoes": "cupboard",
  "Black pepper": "cupboard",
  Cereal: "cupboard",
  "Frozen peas": "frozen",
  "Frozen berries": "frozen",
  "Ice cream": "frozen",
  "Oven chips": "frozen",
  "Orange juice": "drinks",
  "Tea bags": "drinks",
  Wine: "alcohol",
  Lager: "alcohol",
  "Bottle of red wine": "alcohol",
  "Tonic water": "drinks",
  "Toilet roll": "household",
  "Kitchen roll": "household",
  "Washing up liquid": "household",
  // Traps: the longer, more specific phrase must win
  "Coconut milk": "cupboard",
  "Peanut butter": "cupboard",
  "Butter beans": "cupboard",
  "Chicken stock paste": "cupboard",
  "Beef stock paste": "cupboard",
  "Egg noodle nest": "cupboard",
  "Glazed burger bun": "bakery",
  "Tortilla chips": "cupboard",
  "Panko breadcrumbs": "cupboard",
  "Sugar snap peas": "fruit-veg",
  Chickpeas: "cupboard",
  "Cider vinegar": "cupboard",
  "Red wine vinegar dressing": "cupboard",
  "Red wine jus paste": "cupboard",
  "Ground coriander": "cupboard",
  "Chilli flakes": "cupboard",
  "Sweet chilli sauce": "cupboard",
  "Ginger, garlic & lemongrass puree": "cupboard",
  "Sun-dried tomato paste": "cupboard",
  "Finely chopped tomatoes with basil": "cupboard",
  "Butternut squash": "fruit-veg",
  "Cream cheese": "dairy",
  "Ice cream sandwich": "frozen",
  "Olive oil for the dressing": "cupboard",
  "Sugar for the sauce": "bakery",
  // Home baking lives with bakery & eggs
  "Plain flour": "bakery",
  "Self raising flour": "bakery",
  Cornflour: "bakery",
  "Caster sugar": "bakery",
  "Icing sugar": "bakery",
  Bicarb: "bakery",
  "Bicarbonate of soda": "bakery",
  "Baking powder": "bakery",
  "Vanilla extract": "bakery",
  "Cocoa powder": "bakery",
  "Golden syrup": "bakery",
  "Chocolate chips": "bakery",
  "Ground almonds": "bakery",
  "Desiccated coconut": "bakery",
  Sultanas: "bakery",
  // ...but not things that merely mention a baking word
  "Vanilla ice cream": "frozen",
  "Vanilla yoghurt": "dairy",
  "Flaked almonds": "cupboard",
  "Milk chocolate": "cupboard",
  // Unknown words fall through
  Zzyzx: "other",
  "": "other",
};

test("classifies everyday items and compound-name traps", () => {
  const wrong = Object.entries(EXPECTED)
    .map(([name, aisle]) => ({ name, expected: aisle, got: classifyAisle(name) }))
    .filter((r) => r.got !== r.expected);
  assert.deepEqual(wrong, []);
});

test("every ingredient in the bundled recipes lands in a real aisle", () => {
  const dir = path.join(__dirname, "..", "data", "recipes");
  const names = new Set<string>();
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    const recipes = JSON.parse(readFileSync(path.join(dir, file), "utf8")) as {
      ingredients?: { name?: string }[];
      pantry?: { name?: string }[];
    }[];
    for (const recipe of recipes) {
      for (const item of [...(recipe.ingredients ?? []), ...(recipe.pantry ?? [])]) {
        if (item.name?.trim()) names.add(item.name.trim());
      }
    }
  }
  assert.ok(names.size > 50, "expected the recipe data to load");
  const unmatched = [...names].filter((name) => classifyAisle(name) === "other");
  assert.deepEqual(unmatched, []);
});

test("household overrides beat the built-in guess, matched loosely", () => {
  const overrides = { [aisleKey("Feta")]: "cupboard" as AisleId };
  assert.equal(aisleFor("feta", overrides), "cupboard");
  assert.equal(aisleFor("  FETA ", overrides), "cupboard");
  assert.equal(aisleFor("Halloumi", overrides), "dairy");
});

test("aisle order: keeps a valid custom order as is", () => {
  const custom = [...DEFAULT_AISLE_ORDER].reverse();
  assert.deepEqual(normalizeAisleOrder(custom), custom);
});

test("aisle order: drops junk and duplicates, falls back to default", () => {
  assert.deepEqual(normalizeAisleOrder(null), DEFAULT_AISLE_ORDER);
  assert.deepEqual(normalizeAisleOrder("nope"), DEFAULT_AISLE_ORDER);
  const messy = ["bakery", "bakery", "bogus", 7, ...DEFAULT_AISLE_ORDER];
  const result = normalizeAisleOrder(messy);
  assert.equal(result[0], "bakery");
  assert.equal(result.length, DEFAULT_AISLE_ORDER.length);
  assert.equal(new Set(result).size, result.length);
});

test("aisle order: a missing aisle slots in after its default neighbour", () => {
  // e.g. an order saved before "alcohol" existed
  const saved = DEFAULT_AISLE_ORDER.filter((id) => id !== "alcohol");
  const moved = ["frozen", ...saved.filter((id) => id !== "frozen")];
  const result = normalizeAisleOrder(moved);
  assert.equal(result[0], "frozen");
  assert.equal(result.indexOf("alcohol"), result.indexOf("bakery") + 1);
  assert.equal(result.length, DEFAULT_AISLE_ORDER.length);
});
