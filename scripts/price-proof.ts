/**
 * Prices five recipes as one shop, to check the sums against a real receipt.
 *   npm run price:proof            # for 2 people
 *   npm run price:proof -- 4       # for 4
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { priceBasket, basketQty, type PricedIngredient } from "../lib/basket";
import type { Recipe } from "../lib/types";

const servings = Number(process.argv[2] ?? 2);
if (!Number.isInteger(servings) || servings < 1 || servings > 12) {
  console.error("Servings must be a whole number from 1 to 12.");
  process.exit(1);
}

const readJson = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const proof = readJson("data/pricing/sainsburys-proof.json") as {
  shop: string;
  collected: string;
  source: string;
  recipes: string[];
  ingredients: PricedIngredient[];
};
const recipes = readdirSync("data/recipes")
  .filter((file) => file.endsWith(".json"))
  .flatMap((file) => readJson(path.join("data/recipes", file)) as Recipe[]);
const chosen = proof.recipes.map((id) => {
  const recipe = recipes.find((r) => r.id === id);
  if (!recipe) throw new Error(`No recipe ${id}`);
  return recipe;
});

const basket = priceBasket(
  chosen.flatMap((recipe) =>
    recipe.ingredients.map((item) => ({
      name: item.name,
      qty: basketQty(item, servings, recipe.servings),
    })),
  ),
  proof.ingredients,
);

const pounds = (pence: number) => `£${(pence / 100).toFixed(2)}`;
const amount = (n: number, unit: string) => `${Math.round(n * 10) / 10}${unit === "each" ? "" : unit}`;

console.log(`${proof.shop}, ${chosen.length} dinners for ${servings}, prices collected ${proof.collected}`);
console.log(proof.source);
for (const recipe of chosen) console.log(`  - ${recipe.title}`);
for (const keeps of [false, true]) {
  console.log(keeps ? "\nKeeps for later weeks" : "\nFresh");
  for (const line of basket.lines.filter((l) => l.keeps === keeps)) {
    const packs = line.packs.map(({ pack, count }) => `${count} x ${pack.name}`).join(" + ");
    console.log(
      `  ${pounds(line.pence).padStart(6)}  ${packs}  [need ${amount(line.need, line.unit)}, left ${amount(line.leftover, line.unit)}]${line.assumed ? " *" : ""}`,
    );
  }
}
if (basket.unpriced.length) {
  console.log("\nNOT PRICED (totals are too low by these)");
  for (const item of basket.unpriced) console.log(`  ${item.name}, ${item.qty}: ${item.reason}`);
}
console.log(`\nTill total, empty cupboard:         ${pounds(basket.pence)}`);
console.log(`Till total, cupboard already full:  ${pounds(basket.pence - basket.keepsPence)}`);
console.log(`Cost of only the amounts used:      ${pounds(basket.usedPence)}`);
console.log("* includes an assumed weight or count, see data/pricing/sainsburys-proof.json");
