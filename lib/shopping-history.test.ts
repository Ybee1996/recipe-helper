import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  SHOPPING_HISTORY_STORAGE_KEY,
  loadShoppingHistory,
  matchShoppingHistory,
  recordShoppingHistory,
} from "./shopping-history";

const store = new Map<string, string>();
Object.assign(globalThis, {
  window: globalThis,
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  },
});

beforeEach(() => store.clear());

test("suggests typed items by name only, latest first", () => {
  recordShoppingHistory("Milk");
  recordShoppingHistory("Mince");
  recordShoppingHistory(" milk ");
  assert.deepEqual(matchShoppingHistory("mi", new Set()), [{ name: "milk" }, { name: "Mince" }]);
  assert.deepEqual(matchShoppingHistory("mi", new Set(["milk"])), [{ name: "Mince" }]);
});

test("drops entries an older version saved with a quantity", () => {
  store.set(
    SHOPPING_HISTORY_STORAGE_KEY,
    JSON.stringify([
      { name: "Chicken thighs", qty: "500g" },
      { name: "Chocolate", qty: "" },
    ]),
  );
  assert.deepEqual(loadShoppingHistory(), [{ name: "Chocolate" }]);
  recordShoppingHistory("Chicken thighs");
  assert.deepEqual(matchShoppingHistory("ch", new Set()), [
    { name: "Chicken thighs" },
    { name: "Chocolate" },
  ]);
});
