import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cardFields,
  diffWords,
  editIsCopy,
  matchCard,
  reviewIsClean,
  reviewRecipe,
  words,
  type HfCard,
} from "./hf-cards";

const korma: HfCard = {
  key: "chicken-01",
  pdf: { file: "chicken.pdf", page: 1 },
  protein: "chicken",
  dishGuess: "Korma",
  ingredients: [
    { name: "Basmati Rice", qty2: "150g", qty3: "225g", qty4: "300g" },
    { name: "Korma Style Paste", qty2: "1 sachet", qty3: "1 1/2 sachets", qty4: "2 sachets" },
    { name: "Diced Chicken Thigh", qty2: "280g", qty3: "420g", qty4: "560g" },
    { name: "Baby Spinach", qty2: "100g", qty3: "150g", qty4: "200g" },
  ],
  pantry: [{ name: "Butter", qty2: "20g", qty3: "30g", qty4: "40g" }],
  steps: [
    {
      n: 1,
      title: "Cook the Rice",
      text: "a) Boil a full kettle. b) Add the rice and cook for 10-12 mins.",
    },
    {
      n: 2,
      title: "Build the Flavour",
      text:
        "a) Stir in the korma style paste. b) Add the chicken. IMPORTANT: Wash your hands and equipment after handling raw chicken and its packaging. c) Simmer, 8-10 mins.",
    },
  ],
};

const stew: HfCard = {
  ...korma,
  key: "veggie-06",
  ingredients: [
    { name: "Couscous", qty2: "120g", qty3: "180g", qty4: "240g" },
    { name: "Chickpeas", qty2: "1 carton", qty3: "1 1/2 cartons", qty4: "2 cartons" },
    { name: "Baharat", qty2: "1 sachet", qty3: "1 sachet", qty4: "2 sachets" },
  ],
  pantry: [],
  steps: [
    { n: 1, title: "Make the Couscous", text: "Boil a kettle and pour over the couscous." },
  ],
};

// What the first automated reading stored: no letters, safety note dropped.
const stored = {
  ingredients: korma.ingredients,
  pantry: [{ name: "Butter", qty2: "20g", qty3: "30g", qty4: "40g", pantry: true }],
  steps: [
    { n: 1, title: "Cook the Rice", text: "Boil a full kettle. Add the rice and cook for 10–12 mins." },
    { n: 2, title: "Build the Flavour", text: "Stir in the korma style paste. Add the chicken. Simmer, 8-10 mins." },
  ],
};

test("words ignores sub-step letters, dashes and fraction style", () => {
  assert.deepEqual(words("a) Cook 10–12 mins. b) Add ½ tsp"), words("Cook 10-12 mins. Add 1/2 tsp"));
});

test("matches a recipe with missing text to its card, not another", () => {
  const result = matchCard(stored, [stew, korma]);
  assert.equal(result.kind, "matched");
  assert.equal(result.kind === "matched" && result.card.key, "chicken-01");
});

test("a card scanned twice is not ambiguous", () => {
  const result = matchCard(stored, [korma, { ...korma, key: "chicken-09" }, stew]);
  assert.equal(result.kind, "matched");
});

test("picks the closer of two printings of the same dish", () => {
  const reprint: HfCard = {
    ...korma,
    key: "chicken-12",
    steps: [
      { ...korma.steps[0], text: "a) Boil a full kettle. b) When boiling, add the rice and cook for 10-12 mins." },
      korma.steps[1],
    ],
  };
  const result = matchCard(cardFields(reprint), [korma, reprint]);
  assert.equal(result.kind === "matched" && result.card.key, "chicken-12");
});

test("an unrelated recipe matches nothing", () => {
  const result = matchCard(cardFields(stew), [korma]);
  assert.equal(result.kind, "none");
});

test("review reports missing words and layout-only steps", () => {
  const review = reviewRecipe(stored, cardFields(korma));
  assert.equal(review.stepChanges.length, 2);
  assert.equal(review.stepChanges[0].missingWords, 0);
  assert.equal(review.stepChanges[1].missingWords, 13);
  assert.equal(review.layoutOnly, false);
  assert.deepEqual(review.ingredientChanges, []);
  const added = review.stepChanges[1].diff.filter((d) => d.op === "add").map((d) => d.text);
  assert.deepEqual(added, [
    "IMPORTANT: Wash your hands and equipment after handling raw chicken and its packaging. c)",
  ]);
});

test("review reports ingredient quantity and missing ingredients", () => {
  const changed = {
    ...stored,
    ingredients: [
      { ...korma.ingredients[0], qty4: "200g" },
      ...korma.ingredients.slice(1, 3),
    ],
  };
  const review = reviewRecipe(changed, cardFields(korma));
  assert.deepEqual(
    review.ingredientChanges.map((c) => [c.kind, (c.after ?? c.before)?.name]),
    [
      ["changed", "Basmati Rice"],
      ["missing", "Baby Spinach"],
    ],
  );
});

test("Custom Recipe add-ons are kept only where the recipe already lists them", () => {
  const prawns = { name: "King Prawns", qty2: "90g", qty3: "135g", qty4: "180g" };
  const card: HfCard = { ...korma, addOns: [prawns] };
  assert.ok(!cardFields(card, stored).ingredients.some((i) => i.name === "King Prawns"));
  const withPrawns = { ...stored, ingredients: [...stored.ingredients, prawns] };
  assert.ok(cardFields(card, withPrawns).ingredients.some((i) => i.name === "King Prawns"));
});

test("a recipe that already equals its card is clean", () => {
  assert.ok(reviewIsClean(reviewRecipe(cardFields(korma), cardFields(korma))));
});

test("diffWords keeps unchanged runs and marks additions", () => {
  assert.deepEqual(diffWords("Boil the kettle.", "Boil the full kettle."), [
    { op: "same", text: "Boil the" },
    { op: "add", text: "full" },
    { op: "same", text: "kettle." },
  ]);
});

test("an edit-form copy of unchanged steps counts as a copy, a real edit does not", () => {
  const copy = stored.steps.map((s, i) => ({ ...s, n: i + 1 }));
  assert.ok(editIsCopy("steps", copy, stored.steps));
  const changed = [{ ...copy[0], text: `${copy[0].text} Add extra salt.` }, copy[1]];
  assert.ok(!editIsCopy("steps", changed, stored.steps));
  const pantryCopy = stored.pantry.map(({ pantry: _p, ...rest }) => rest);
  assert.ok(editIsCopy("pantry", pantryCopy, stored.pantry));
});

