import assert from "node:assert/strict";
import { test } from "node:test";
import type { PricedIngredient } from "./basket";
import { priceBasket } from "./basket";
import { viewFor } from "./plan-steps";
import { applyChecks, checksFrom, parsePence, shoppedLines, type PriceCheck } from "./price-checks";
import { NEW_PLAN, dropFinished, parsePlan } from "./saved-plan";

const NOW = Date.parse("2027-01-10T12:00:00Z");
const list: PricedIngredient[] = [
  { key: "Rice", unit: "g", keeps: true, packs: [{ name: "Shop Rice 500g", size: 500, pence: 90, cardPence: 75 }] },
  { key: "Dill", unit: "g", keeps: false, estimate: "typical price", packs: [{ name: "Dill", size: 20, pence: 65 }] },
];
const check = (over: Partial<PriceCheck>): PriceCheck => ({
  shop: "aldi", item: "Rice", pack: "Shop Rice 500g", size: 500, pence: 110, shown: 90, guess: false, insteadOf: null, standard: null, at: "2027-01-03T12:00:00Z", ...over,
});
const rice = (checks: PriceCheck[], from = list) => applyChecks(from, checks, "aldi", { now: NOW })[0].packs[0];

test("a paid price is used until the online price moves or it gets old", () => {
  assert.equal(rice([check({})]).pence, 110);
  assert.equal(rice([check({ shop: "lidl" })]).pence, 90, "another shop's");
  assert.equal(rice([check({ at: "2026-10-01T12:00:00Z" })]).pence, 90, "old");
  assert.equal(rice([check({ shown: 85 })]).pence, 90, "online has moved since");
});

test("a paid price replaces an estimate for good", () => {
  const dill = check({ item: "Dill", pack: "Dill", size: 20, pence: 52, shown: 65, at: "2026-01-01T12:00:00Z" });
  const [, after] = applyChecks(list, [dill], "aldi", { now: NOW });
  assert.equal(after.estimate, undefined);
  assert.equal(after.packs[0].pence, 52);
});

test("only changes need typing, and guesses come first", () => {
  const basket = priceBasket([{ name: "Rice", qty: "900g" }, { name: "Dill", qty: "10g" }], list);
  const lines = shoppedLines(basket, list);
  assert.deepEqual(lines.map(({ item, count }) => [item, count]), [["Dill", 1], ["Rice", 2]]);
  const paid = (p: Record<number, number | null>, card = false) =>
    checksFrom("aldi", lines, p, card).map(({ item, pence }) => [item, pence]);
  assert.deepEqual(paid({}), [["Dill", 65], ["Rice", 90]]);
  assert.deepEqual(paid({ 1: 220 }), [["Dill", 65], ["Rice", 110]], "a line total covers both packs");
  assert.deepEqual(paid({ 0: null }), [["Rice", 90]], "not bought, nothing learned");
  assert.deepEqual(paid({}, true), [["Dill", 65], ["Rice", 90]], "the card price isn't the shelf price");
});

test("checking again after a correction still compares with the online price", () => {
  const mine = applyChecks(list, [check({})], "aldi", { now: NOW });
  const lines = shoppedLines(priceBasket([{ name: "Rice", qty: "100g" }], mine), list);
  const [again] = checksFrom("aldi", lines, {}, false);
  assert.equal(again.pence, 110);
  assert.equal(rice([{ ...again, at: "2027-01-09T12:00:00Z" }]).pence, 110);
});

test("reads money as people type it", () => {
  assert.deepEqual(["1.45", "£2", ".80", "1,5", "", "0", "abc", "1.455"].map(parsePence), [145, 200, 80, 150, null, null, null, null]);
});

test("an address opens its step only once the plan has got that far", () => {
  assert.equal(viewFor("budget", NEW_PLAN), "budget");
  assert.equal(viewFor("list", NEW_PLAN), "people");
  const made = { ...NEW_PLAN, dinners: [{ id: "a", locked: false, serves: 2 }] };
  assert.equal(viewFor(null, made), "dinners");
  assert.equal(viewFor("list", made), "list");
  assert.equal(viewFor(null, { ...made, upToDate: true }), "done");
  assert.equal(viewFor("check", made), "dinners");
});

test("last week's plan makes way, keeping the choices and the price check", () => {
  const shopped = { shop: "aldi" as const, lines: shoppedLines(priceBasket([{ name: "Dill", qty: "1g" }], list), list), paid: { 0: null }, swaps: {}, usedCard: false, checked: false };
  const plan = parsePlan(JSON.stringify({ ...NEW_PLAN, shop: "aldi", upToDate: true, shopped, dinners: [{ id: "a", serves: 2 }], saved: [{ recipeId: "a", cookDate: "2027-01-03" }] }));
  assert.deepEqual(plan.shopped, shopped);
  assert.equal(dropFinished(plan, "2027-01-03"), plan);
  const next = dropFinished(plan, "2027-01-04");
  assert.deepEqual([next.dinners, next.shop, next.shopped], [[], "sainsburys", shopped]);
});
