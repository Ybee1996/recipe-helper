import assert from "node:assert/strict";
import { test } from "node:test";
import { packFromName, parsePricePage, productCore } from "./price-source";

const card = (id: number, shop: string, name: string, unit: string, abs = "") =>
  `<a class="pcard" href="/product/${id}"><span class="pc-rank">1</span><span class="pc-main"><span class="pc-name">${name}</span><span class="pc-meta"><span class="pc-store">${shop}</span></span></span><span class="pc-price"><span class="pc-unit">${unit}</span>${abs ? `<span class="pc-abs">${abs}</span>` : ""}</span></a>`;
const one = (...args: Parameters<typeof card>) => parsePricePage(card(...args))[0];

test("reads a plain price", () => {
  assert.deepEqual(one(1, "Sainsbury&#x27;s", "Sainsbury&#x27;s Passata 500g", "£1.20/kg", "£0.60"), {
    id: "1",
    shop: "sainsburys",
    name: "Sainsbury's Passata 500g",
    pence: 60,
    grams: 500,
  });
});

test("a card offer keeps the shelf price as the price", () => {
  const product = one(2, "Tesco", "Egg Noodles 250G", "£3.00/kg", "<s>£3.80/kg</s> Clubcard");
  assert.equal(product.pence, 95);
  assert.equal(product.cardPence, 75);
  const each = one(3, "Tesco", "Lemons 4 Pack", "£0.30/each", "<s>£0.36/each</s> Clubcard");
  assert.equal(each.pence, 144);
  assert.equal(each.cardPence, 120);
});

test("a card offer with no pack size can't be priced, so it is dropped", () => {
  assert.equal(one(4, "Sainsbury&#x27;s", "Naan", "£3.00/kg", "<s>£4.00/kg</s> Nectar"), undefined);
});

test("a price cut uses today's price, not the old one", () => {
  assert.equal(one(5, "Waitrose", "Paratha 400g", "£3.75/kg", "<s>£1.95</s> −23% £1.50").pence, 150);
});

test("a missing size comes from the unit price", () => {
  assert.equal(one(6, "Waitrose", "Essential Penne", "£1.40/kg", "£0.70").grams, 500);
  assert.equal(one(7, "Waitrose", "Mini Apples", "£0.17/each", "£1.00").count, 6);
});

test("other shops are ignored", () => {
  assert.deepEqual(parsePricePage(card(8, "Ocado", "Naan 300g", "£3.00/kg", "£0.90")), []);
});

test("pack sizes in names", () => {
  assert.deepEqual(packFromName("Chopped Tomatoes 4 X 400G"), { count: 4, grams: 1600 });
  assert.deepEqual(packFromName("Limes x5"), { count: 5 });
  assert.deepEqual(packFromName("Milk 1.13L (2 pint)").grams, 1130);
});

test("the core of a name leaves what the thing is", () => {
  assert.equal(productCore("Sainsbury's British or Irish 5% Fat Beef Mince 500g"), "beef mince");
  assert.notEqual(productCore("Nutriburst Super Greens Apple Gummies 30's"), "apples");
});
