import assert from "node:assert/strict";
import { test } from "node:test";
import { budgetStatus, buildPlan as build, mealsNeeded, mealsToAdd, eligibleRecipes, packLabel, planBasket, planItems, type PlanRules } from "./planner";
import { priceList } from "./price-catalogue";
import { choicesKey, isStale, parsePlan, NEW_PLAN } from "./saved-plan";
import type { Recipe } from "./types";

const recipe = (id: string, ingredients: [string, string][], extra: Partial<Recipe> = {}): Recipe => ({
  id,
  title: id,
  source: "hellofresh",
  protein: "beef",
  servings: 2,
  tags: [],
  allergens: [],
  ingredients: ingredients.map(([name, qty2]) => ({ name, qty2 })),
  pantry: [],
  tools: [],
  steps: [],
  highProtein: false,
  ...extra,
});
const prices = priceList("sainsburys", [
  { id: "1", shop: "sainsburys", name: "Beef Mince 500g", pence: 350, grams: 500 },
  { id: "2", shop: "sainsburys", name: "King Prawns 150g", pence: 900, grams: 150 },
  { id: "3", shop: "sainsburys", name: "Pork Mince 500g", pence: 245, grams: 500 },
]);
const rules: PlanRules = { budgetPence: 1000, people: 2, serves: 2, nights: 2, maxMinutes: null, proteins: [], dietary: [], standards: [] };

/** Two meals for 2 unless told otherwise; `keep` holds recipe ids. */
const buildPlan = ({ keep = [null, null], ...rest }: Omit<Parameters<typeof build>[0], "slots"> & { keep?: (string | null)[] }) =>
  build({ ...rest, slots: keep.map((id) => ({ id, serves: 2 })) }).map((meal) => meal.recipe);

const chilli = recipe("chilli", [["Beef Mince", "240g"], ["Unsalted Butter", "20g"]], {
  pantry: [{ name: "Water", qty2: "100ml" }, { name: "Olive Oil", qty2: "1 tbsp" }],
});
const burger = recipe("burger", [["Beef Mince", "240g"]]);
const prawns = recipe("prawns", [["King Prawns", "150g"]], { protein: "fish" });
const pork = recipe("pork", [["Pork Mince", "240g"]], { protein: "pork" });

test("only what needs buying is priced, and ticks override that", () => {
  const items = planItems([{ recipe: chilli, serves: 2 }, { recipe: burger, serves: 2 }], {});
  assert.deepEqual(items.map(({ key, buy }) => [key, buy]), [["Beef mince", true], ["Butter", false], ["Olive oil", false]]);
  assert.equal(planBasket(items, prices).pence, 350, "one pack covers both");
  assert.equal(planBasket(planItems([{ recipe: chilli, serves: 2 }], { "Beef mince": false }), prices).pence, 0);
  const butter = planBasket(planItems([{ recipe: chilli, serves: 2 }], { Butter: true }), prices);
  assert.deepEqual(butter.unpriced.map(({ name }) => name), ["Butter"]);
});

test("amounts follow the number of people", () => {
  assert.equal(planBasket(planItems([{ recipe: chilli, serves: 6 }], {}), prices).pence, 700);
});

test("a plan avoids going over budget and keeps locked dinners", () => {
  const all = [prawns, chilli, burger, pork];
  for (let seed = 0; seed < 20; seed++) {
    const plan = buildPlan({ recipes: all, rules, prices, seed });
    assert.equal(plan.length, 2);
    assert.ok(!plan.includes(prawns));
    const kept = buildPlan({ recipes: all, rules, prices, seed, keep: [null, "prawns"] });
    assert.equal(kept[1], prawns);
    const swapped = buildPlan({ recipes: all, rules, prices, seed, keep: ["pork", null], avoid: ["chilli"] });
    assert.ok(!swapped.includes(chilli));
  }
});

test("too few recipes gives a shorter plan, never a repeat", () => {
  assert.deepEqual(buildPlan({ recipes: [pork], rules, prices, seed: 1 }), [pork]);
});

test("bigger meals cover more evenings, so fewer are cooked", () => {
  const five = { ...rules, people: 2, nights: 5 };
  assert.equal(mealsToAdd({ ...five, serves: 2 }, []), 5);
  assert.equal(mealsToAdd({ ...five, serves: 4 }, []), 3);
  assert.equal(mealsToAdd({ ...five, serves: 3 }, []), 5, "one spare portion isn't an evening");
  assert.equal(mealsToAdd({ ...five, serves: 4 }, [{ serves: 4 }, { serves: 2 }]), 1);
});

test("knows how many meals are enough", () => {
  const four = { ...rules, people: 2, serves: 4, nights: 4 };
  const meals = (...serves: number[]) => serves.map((n) => ({ serves: n }));
  assert.equal(mealsNeeded(four, meals(4, 4, 4, 4, 4)), 2);
  assert.equal(mealsNeeded(four, meals(2, 4, 4, 4)), 3);
  assert.equal(mealsNeeded(four, meals(4)), 1);
});

test("dinners from before choices were recorded count as out of date", () => {
  const old = parsePlan('{"rules":{"people":2,"serves":4,"nights":4},"dinners":[{"id":"x","serves":4}]}');
  assert.equal(isStale(old), true);
  assert.equal(isStale({ ...old, madeFor: choicesKey(old) }), false);
});

test("each meal is bought for the number it serves", () => {
  const items = planItems([{ recipe: chilli, serves: 4 }, { recipe: burger, serves: 2 }], {});
  assert.equal(planBasket(items, prices).lines[0].need, 720);
});

test("two cards with one title count as the same dinner", () => {
  const twin = { ...pork, id: "pork-2" };
  assert.equal(buildPlan({ recipes: [pork, twin], rules, prices, seed: 1 }).length, 1);
});

test("similar dinners are spread out", () => {
  const named = (id: string, title: string) => ({ ...recipe(id, [["Beef Mince", "240g"]]), title });
  const all = [
    named("a", "Beef Keema"),
    named("b", "Beef Keema Naans"),
    named("c", "Keema with Garlic Yoghurt"),
    named("d", "Beef Tacos"),
  ];
  for (let seed = 0; seed < 20; seed++) {
    const keemas = buildPlan({ recipes: all, rules, prices, seed }).filter((r) => r.title.includes("Keema"));
    assert.equal(keemas.length, 1);
  }
});

test("garlic goes on the list as bulbs", () => {
  const garlic = priceList("sainsburys", [
    { id: "4", shop: "sainsburys", name: "Garlic x4", pence: 87, count: 4 },
    { id: "5", shop: "sainsburys", name: "Garlic", pence: 30 },
  ]);
  const few = recipe("few", [["Garlic Clove", "4"]]);
  const lots = recipe("lots", [["Garlic Clove", "32"]]);
  assert.equal(packLabel(planBasket(planItems([{ recipe: few, serves: 2 }], {}), garlic).lines[0]), "1 bulb");
  assert.equal(packLabel(planBasket(planItems([{ recipe: lots, serves: 2 }], {}), garlic).lines[0]), "4 bulbs");
});

test("rules filter recipes; an unknown cooking time isn't a reason to drop one", () => {
  const quick = recipe("quick", [["Beef Mince", "240g"]], { cookTimeMin: 20 });
  const slow = recipe("slow", [["Beef Mince", "240g"]], { cookTimeMin: 90 });
  const cake = recipe("cake", [["Flour", "200g"]], { protein: "dessert" });
  const ids = (next: Partial<PlanRules>) =>
    eligibleRecipes([quick, slow, burger, cake, pork], { ...rules, ...next }).map(({ id }) => id);
  assert.deepEqual(ids({ maxMinutes: 30 }), ["quick", "burger", "pork"]);
  assert.deepEqual(ids({ proteins: ["pork"] }), ["pork"]);
});

test("slightly over is its own status", () => {
  assert.equal(budgetStatus(4000, 4000), "within");
  assert.equal(budgetStatus(4400, 4000), "slightly-over");
  assert.equal(budgetStatus(4401, 4000), "over");
});

test("list labels say what to pick up, in 8 characters", () => {
  const [line] = planBasket(planItems([{ recipe: chilli, serves: 6 }], {}), prices).lines;
  assert.equal(packLabel(line), "2×500g");
});

test("a plan saved before meals had a size keeps its amounts", () => {
  const old = parsePlan('{"rules":{"people":2,"nights":5},"dinners":[{"id":"x","locked":true}]}');
  assert.deepEqual(old.dinners, [{ id: "x", locked: true, serves: 2 }]);
  assert.equal(old.rules.serves, 4);
});

test("a damaged saved plan falls back to the defaults", () => {
  assert.deepEqual(parsePlan("{oops"), NEW_PLAN);
  assert.deepEqual(parsePlan('{"shop":"asda","rules":{"people":99},"dinners":[3]}'), NEW_PLAN);
});

test("within budget, a cheaper dinner isn't picked every time", () => {
  const cheap = recipe("cheap", [["Pork Mince", "240g"]]);
  const dearer = recipe("dearer", [["Beef Mince", "240g"]]);
  const first = (recent: Record<string, number> = {}) =>
    Array.from({ length: 40 }, (_, seed) => buildPlan({ recipes: [cheap, dearer], rules: { ...rules, budgetPence: 5000 }, prices, seed, keep: [null], recent })[0].id);
  const often = first().filter((id) => id === "dearer").length;
  assert.ok(often > 10 && often < 30, String(often));
  assert.ok(first({ cheap: 3 }).every((id) => id === "dearer"), "had last week");
  assert.ok(first({ cheap: 100 }).includes("cheap"), "long enough ago");
});
