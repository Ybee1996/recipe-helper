import assert from "node:assert/strict";
import { test } from "node:test";
import { displayQty } from "./filters";
import { estimateCookTime } from "./cook-time";
import { listChanges } from "./plan-list";
import { recipeLink, servesFromHash } from "./recipe-link";
import type { Recipe } from "./types";

const item = (id: string, name: string, qty: string, checked = true) => ({ id, name, qty, checked });

test("updating a plan keeps what is already in the trolley", () => {
  const list = [item("1", "Rice", "500g"), item("2", "Onion", "3"), item("3", "Garlic", "1 bulb"), item("4", "Cod", "300g"), item("5", "Peas", "1kg", false)];
  const changes = listChanges(list, [
    { name: "Rice", qty: "500g" },
    { name: "Onion", qty: "2" },
    { name: "Garlic", qty: "2 bulbs" },
    { name: "Peas", qty: "2×1kg" },
    { name: "Lime", qty: "1" },
  ]);
  assert.deepEqual(changes, {
    add: [{ name: "Lime", qty: "1" }],
    qtys: [{ id: "2", qty: "2" }, { id: "3", qty: "2 bulbs" }, { id: "5", qty: "2×1kg" }],
    untick: ["3"],
    remove: ["4"],
  });
});

test("packs in another size count by what they hold", () => {
  const untick = (had: string, need: string) => listChanges([item("1", "Rice", had)], [{ name: "Rice", qty: need }]).untick.length > 0;
  assert.equal(untick("2×500g", "1kg"), false);
  assert.equal(untick("500g+1kg", "1.6kg"), true);
  assert.equal(untick("3", "300g"), true, "can't tell, so check again");
});

test("a second copy of a name goes", () => {
  assert.deepEqual(listChanges([item("1", "Rice", "500g"), item("2", "rice", "500g")], [{ name: "Rice", qty: "500g" }]).remove, ["1"]);
});

const timed = (...texts: string[]) => estimateCookTime({ steps: texts.map((text, i) => ({ n: i + 1, title: "", text })) } as Recipe);

test("cooking time comes from the method, with overlapping steps counted once", () => {
  assert.equal(timed("Simmer for 10-12 mins.", "Fry for 3 mins."), 30);
  assert.equal(timed("Roast for 25-35 mins.", "Meanwhile, fry for 12 mins."), 50);
  assert.equal(timed("Roast for 1 hour."), 75);
  assert.equal(timed("Boil for 12 mins, adding the beans for the last 5 mins."), 30);
  assert.equal(timed("Chop and serve."), null);
});

test("a recipe opens at the portions planned", () => {
  assert.equal(recipeLink("a", 6), "/recipe/a#serves-6");
  assert.equal(recipeLink("a", null), "/recipe/a");
  assert.deepEqual(["#serves-6", "#serves-0", "", "#x"].map(servesFromHash), [6, null, null, null]);
  const rice = { name: "Rice", qty2: "150g", qty3: "225g", qty4: "300g" };
  assert.deepEqual([2, 4, 6, 1].map((n) => displayQty(rice, n)), ["150g", "300g", "450 g", "75 g"]);
});
