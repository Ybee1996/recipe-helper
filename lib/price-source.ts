/**
 * Reads supermarket prices from SmartShelf's public "cheapest …" pages.
 * Lidl isn't there: it doesn't publish its full range online.
 */
export const PRICE_SHOPS = ["sainsburys", "aldi", "tesco", "waitrose"] as const;
export type PriceShop = (typeof PRICE_SHOPS)[number];

export const PRICE_SOURCE_URL = "https://smartshelf.org.uk";

/** One product as the page shows it, before it is matched to an ingredient. */
export interface ShopProduct {
  id: string;
  shop: PriceShop;
  name: string;
  /** Shelf price without a loyalty card. */
  pence: number;
  /** Price with a Nectar card or Clubcard, when lower. */
  cardPence?: number;
  /** Grams (or ml, counted as grams) in the pack, when known. */
  grams?: number;
  /** Items in the pack, when known. */
  count?: number;
}

const SHOP_NAMES: Record<string, PriceShop> = {
  "Sainsbury's": "sainsburys",
  Aldi: "aldi",
  Tesco: "tesco",
  Waitrose: "waitrose",
};

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decode(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/g, (whole, name: string) => ENTITIES[name] ?? whole)
    .replace(/’/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

const GRAMS: Record<string, number> = { g: 1, kg: 1000, ml: 1, cl: 10, l: 1000, ltr: 1000, litre: 1000 };
const WEIGHT = String.raw`(\d+(?:\.\d+)?)\s*(kg|g|ml|cl|ltr|litre|l)\b`;

/** Pack weight and item count printed in a product name. */
export function packFromName(name: string): { grams?: number; count?: number } {
  const out: { grams?: number; count?: number } = {};
  const multi = new RegExp(String.raw`(\d+)\s*x\s*${WEIGHT}`, "i").exec(name);
  // Aldi repeats the weight ("Pasta 500g 500 g"); any of them will do.
  const weight = new RegExp(WEIGHT, "i").exec(name);
  if (multi) {
    out.count = Number(multi[1]);
    out.grams = out.count * Number(multi[2]) * GRAMS[multi[3].toLowerCase()];
  } else if (weight) {
    out.grams = Number(weight[1]) * GRAMS[weight[2].toLowerCase()];
  }
  const count =
    /\b(\d+)\s*(?:pack|each|pk)\b/i.exec(name) ??
    /\bx\s?(\d+)\b(?!\s*(?:kg|g|ml|cl|l)\b)/i.exec(name) ??
    /\bpack of (\d+)\b/i.exec(name) ??
    /^(?:[a-z']+ )?(\d+) (?!x\b)(?=[a-z])/i.exec(name.replace(new RegExp(WEIGHT, "gi"), ""));
  if (count && !multi) out.count = Number(count[1]);
  return out;
}

const penceIn = (text: string): number | null => {
  const found = /£(\d+(?:\.\d+)?)/.exec(text);
  return found ? Math.round(Number(found[1]) * 100) : null;
};

function field(card: string, name: string): string {
  const found = new RegExp(`<span class="${name}">([\\s\\S]*?)</span>`).exec(card);
  return found ? decode(found[1]) : "";
}

/** Products at our shops on one page. Anything it can't read is left out. */
export function parsePricePage(html: string): ShopProduct[] {
  const products: ShopProduct[] = [];
  for (const [, id, card] of html.matchAll(
    /<a class="pcard[^>]*href="\/product\/(\d+)">([\s\S]*?)<\/a>/g,
  )) {
    const shop = SHOP_NAMES[field(card, "pc-store")];
    const name = field(card, "pc-name");
    const unitText = field(card, "pc-unit");
    const priceText = field(card, "pc-abs");
    const unitPrice = Number(/£(\d+(?:\.\d+)?)\/(?:kg|litre|each)/.exec(unitText)?.[1] ?? 0);
    if (!shop || !name) continue;

    const byEach = unitText.endsWith("/each");
    const pack = packFromName(name);
    let pence: number | null;
    let cardPence: number | undefined;
    const card$ = /Nectar|Clubcard/.test(priceText);
    const shelf = penceIn(priceText.replace(/<s>.*?<\/s>/g, (s) => (card$ ? s : "")));
    if (card$ && /\/(?:kg|litre|each)<\/s>/.test(priceText) && shelf !== null) {
      // With a card offer the page gives both prices per kg only.
      const amount = byEach ? pack.count : pack.grams && pack.grams / 1000;
      if (!amount) continue;
      pence = Math.round(shelf * amount);
      cardPence = Math.round(unitPrice * 100 * amount);
    } else if (card$) {
      pence = shelf;
      cardPence = penceIn(unitText) ?? undefined;
    } else {
      pence = shelf ?? (unitPrice ? null : penceIn(unitText));
      // No size printed: the unit price gives it away.
      if (pence !== null && unitPrice > 0) {
        const amount = pence / 100 / unitPrice;
        if (byEach) pack.count ??= Math.max(1, Math.round(amount));
        else pack.grams ??= Math.round((amount * 1000) / 5) * 5;
      }
    }
    if (pence === null || pence <= 0) continue;
    const product: ShopProduct = { id, shop, name, pence, ...pack };
    if (cardPence && cardPence < pence) product.cardPence = cardPence;
    products.push(product);
  }
  return products;
}

const BRANDS =
  /\b(?:sainsbury's|tesco|waitrose|duchy organic|essential|nature's pick|everyday essentials|ashfields|specially selected|emporium|cowbelle|four seasons|asia specialities|asia green garden|ready, set…cook!|cooks' ingredients|taste the difference|finest|no\.?\s?1|so organic|inspired to cook|stamford street co\.?|growers harvest|redmere farms|creamfields|hearty food co\.?|cucina|bramwells|worldwide foods|the fishmonger|village bakery|the pantry|brooklea|imperfectly tasty|the grower's harvest|nightingale farms|suntrail farms|rosedene farms|boswell farms|woodside farms|willow farms|eastmans|ms molly's|stockwell & co\.?|mary ann's dairy|j\.? ?james(?: & family)?|mighty farms|lovett's|hubbard's|greengrocer|by sainsbury's|fairtrade|msc|asc|rspca assured|natoora|eat smart|deli speciale|inspired cuisine|harvest morn|the juice company|happy farms|tastes? of \w+|solesta|bilash|be good to yourself)\b/gi;
const FILLER =
  /\b(?:british|or|irish|scottish|english|italian|spanish|fresh|organic|loose|large|medium|small|extra|very|fine|class \w+|wonky|ripe|unwaxed|free range|slower reared|pack|each|approx|family|value|xxl|minimum|in water|salted water|drained|\(c\))\b/gi;

/** A product name without brand, size and filler: what the thing actually is. */
export function productCore(name: string): string {
  return name
    .toLowerCase()
    .replace(/[®™]/g, "")
    .replace(/è|é|ê/g, "e")
    .replace(/î/g, "i")
    .replace(/\(.*?\)/g, " ")
    .replace(BRANDS, " ")
    .replace(new RegExp(String.raw`(?:\d+\s*x\s*)?${WEIGHT}`, "gi"), " ")
    .replace(/\d+%?\s*fat|\bx\s?\d+\b|\b\d+%?/g, " ")
    .replace(FILLER, " ")
    .replace(/[^a-z& ]+/g, " ")
    .replace(/\b(?:of|in|with|the|and|s)\b(?=\s*$)|^\s*&/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
