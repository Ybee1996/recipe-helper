import { getSql } from "./db";
import { priceList } from "./price-catalogue";
import type { PriceCheck } from "./price-checks";
import { PRICE_PAGES, pricePageUrl } from "./price-pages";
import { PRICE_SHOPS, parsePricePage, type ShopProduct } from "./price-source";
import type { PriceSnapshot, RefreshStep } from "./prices";

/** Pages read per request, one at a time, to go easy on the source. */
const PAGES_PER_STEP = 6;
const PAUSE_MS = 250;
const STEP_BUDGET_MS = 15_000;
const PAGE_TIMEOUT_MS = 6_000;
/** A page this fresh isn't read again, however often someone asks. */
const FRESH_HOURS = 20;

let tableReady = false;

async function ensureTable() {
  if (tableReady) return;
  await getSql()`
    CREATE TABLE IF NOT EXISTS price_pages (
      page text PRIMARY KEY,
      products jsonb NOT NULL,
      fetched_at timestamptz NOT NULL DEFAULT now()
    )
  `;
  await getSql()`
    CREATE TABLE IF NOT EXISTS price_checks (
      shop text NOT NULL,
      item text NOT NULL,
      pack text NOT NULL,
      size double precision NOT NULL,
      pence integer NOT NULL,
      shown integer NOT NULL,
      checked_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (shop, item, pack)
    )
  `;
  // Added after the first version of the table.
  await getSql()`
    ALTER TABLE price_checks
      ADD COLUMN IF NOT EXISTS guess boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS instead_of text,
      ADD COLUMN IF NOT EXISTS standard text
  `;
  tableReady = true;
}

async function loadChecks(): Promise<PriceCheck[]> {
  const rows = (await getSql()`
    SELECT shop, item, pack, size, pence, shown, guess, instead_of, standard, checked_at FROM price_checks
  `) as (Omit<PriceCheck, "at" | "insteadOf"> & { instead_of: string | null; checked_at: string | Date })[];
  return rows.map(({ checked_at, instead_of, ...row }) => ({
    ...row,
    size: Number(row.size),
    insteadOf: instead_of,
    at: new Date(checked_at).toISOString(),
  }));
}

/** Keep the latest price paid for each pack. */
export async function storeChecks(checks: readonly Omit<PriceCheck, "at">[]): Promise<void> {
  await ensureTable();
  const rows = JSON.stringify(checks.map(({ insteadOf, ...check }) => ({ ...check, instead_of: insteadOf })));
  // A newer answer to "what did you buy instead?" replaces the older one, and
  // buying the suggested pack after all takes the answer back.
  await getSql()`
    DELETE FROM price_checks p
    USING jsonb_to_recordset(${rows}::jsonb) AS c(shop text, item text, pack text, instead_of text)
    WHERE p.shop = c.shop AND p.item = c.item AND p.pack <> c.pack
      AND p.instead_of IN (c.instead_of, c.pack)
  `;
  await getSql()`
    INSERT INTO price_checks (shop, item, pack, size, pence, shown, guess, instead_of, standard)
    SELECT DISTINCT ON (shop, item, pack) shop, item, pack, size, pence, shown, guess, instead_of, standard
    FROM jsonb_to_recordset(${rows}::jsonb)
      AS c(shop text, item text, pack text, size double precision, pence integer, shown integer,
           guess boolean, instead_of text, standard text)
    ON CONFLICT (shop, item, pack) DO UPDATE
    SET size = EXCLUDED.size, pence = EXCLUDED.pence, shown = EXCLUDED.shown, guess = EXCLUDED.guess,
        instead_of = COALESCE(EXCLUDED.instead_of, price_checks.instead_of),
        standard = EXCLUDED.standard, checked_at = now()
  `;
}

/** Forget a price, for when it was typed wrongly. */
export async function forgetCheck({ shop, item, pack }: Pick<PriceCheck, "shop" | "item" | "pack">): Promise<void> {
  await ensureTable();
  await getSql()`DELETE FROM price_checks WHERE shop = ${shop} AND item = ${item} AND pack = ${pack}`;
}

export async function loadPrices(): Promise<PriceSnapshot> {
  await ensureTable();
  const rows = (await getSql()`
    SELECT products, fetched_at FROM price_pages WHERE page = ANY(${PRICE_PAGES})
  `) as { products: ShopProduct[]; fetched_at: string | Date }[];
  if (!rows.length) return { updated: null, shops: null };
  const products = new Map<string, ShopProduct>();
  let oldest = Infinity;
  // Oldest first, so the newest reading of a product wins.
  rows.sort((a, b) => +new Date(a.fetched_at) - +new Date(b.fetched_at));
  for (const row of rows) {
    oldest = Math.min(oldest, +new Date(row.fetched_at));
    for (const product of row.products) products.set(product.id, product);
  }
  const all = [...products.values()];
  return {
    updated: new Date(oldest).toISOString(),
    checks: await loadChecks(),
    shops: Object.fromEntries(
      PRICE_SHOPS.map((shop) => [shop, priceList(shop, all)]),
    ) as PriceSnapshot["shops"],
  };
}

/** Null when the page couldn't be read, so the saved copy is kept. */
async function readPage(page: string): Promise<ShopProduct[] | null> {
  try {
    const res = await fetch(pricePageUrl(page), {
      cache: "no-store",
      headers: { "user-agent": "household-meal-planner/1.0" },
      signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const products = parsePricePage(await res.text());
    // Nothing at all more likely means the page's layout changed.
    return products.length ? products : null;
  } catch {
    return null;
  }
}

/** Read the next few out-of-date pages. Call until `remaining` is 0. */
export async function refreshPrices(skip: readonly string[]): Promise<RefreshStep> {
  await ensureTable();
  const sql = getSql();
  const fresh = (await sql`
    SELECT page FROM price_pages
    WHERE fetched_at > now() - make_interval(hours => ${FRESH_HOURS})
  `) as { page: string }[];
  const done = new Set([...fresh.map((row) => row.page), ...skip]);
  const due = PRICE_PAGES.filter((page) => !done.has(page));
  const failed: string[] = [];
  const started = Date.now();
  let read = 0;
  for (const page of due.slice(0, PAGES_PER_STEP)) {
    if (read && Date.now() - started > STEP_BUDGET_MS) break;
    if (read) await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
    read++;
    const products = await readPage(page);
    if (!products) {
      failed.push(page);
      continue;
    }
    await sql`
      INSERT INTO price_pages (page, products, fetched_at)
      VALUES (${page}, ${JSON.stringify(products)}::jsonb, now())
      ON CONFLICT (page) DO UPDATE
      SET products = EXCLUDED.products, fetched_at = EXCLUDED.fetched_at
    `;
  }
  return { total: PRICE_PAGES.length, remaining: due.length - read, failed };
}
