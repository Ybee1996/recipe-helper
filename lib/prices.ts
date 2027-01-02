import type { PricedIngredient } from "./basket";
import { applyStandards, type Standard } from "./standards";
import { applyChecks, type PriceCheck } from "./price-checks";
import type { PriceShop } from "./price-source";
import { readLocal, writeLocal } from "./local-db";
import { onlineFetch } from "./online-fetch";

export type PriceSnapshot = {
  /** When the oldest price in use was read. */
  updated: string | null;
  shops: Record<PriceShop, PricedIngredient[]> | null;
  /** Prices the household paid. Missing in copies saved before these existed. */
  checks?: PriceCheck[];
};

export type RefreshStep = { total: number; remaining: number; failed: string[] };

export const SHOPS = [
  { id: "sainsburys", label: "Sainsbury’s", prices: "sainsburys", card: "Nectar" },
  { id: "aldi", label: "Aldi", prices: "aldi", card: null },
  // Lidl doesn't publish its range online, so Aldi's prices stand in.
  { id: "lidl", label: "Lidl", prices: "aldi", card: null },
  { id: "tesco", label: "Tesco", prices: "tesco", card: "Clubcard" },
  { id: "waitrose", label: "Waitrose", prices: "waitrose", card: null },
] as const satisfies readonly { id: string; label: string; prices: PriceShop; card: string | null }[];
export type ShopId = (typeof SHOPS)[number]["id"];

/** A shop's prices as published, and with what the household paid on top. */
export function shopPrices(snapshot: PriceSnapshot | null, shop: ShopId, standards: readonly Standard[] = []) {
  const source = SHOPS.find(({ id }) => id === shop)!.prices;
  const borrowed = source !== shop;
  const all = snapshot?.shops?.[source] ?? null;
  const online = all && applyStandards(all, standards);
  return online && { online, borrowed, prices: applyChecks(online, snapshot?.checks ?? [], shop, { borrowed }) };
}

/** Remember what was paid. Needs a connection. */
export async function saveChecks(checks: Omit<PriceCheck, "at">[]): Promise<void> {
  const res = await onlineFetch("/api/prices/checks", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ checks }),
  });
  if (!res.ok) throw new Error("Couldn’t save your prices. Try again in a moment.");
}

/** Forget one paid price. Needs a connection. */
export async function forgetPrice({ shop, item, pack }: PriceCheck): Promise<void> {
  const res = await onlineFetch("/api/prices/checks", {
    method: "DELETE",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ shop, item, pack }),
  });
  if (!res.ok) throw new Error("Couldn’t remove that. Try again in a moment.");
}

function parseSnapshot(value: unknown): PriceSnapshot | null {
  const snapshot = value as PriceSnapshot | null;
  return snapshot && typeof snapshot === "object" && "shops" in snapshot ? snapshot : null;
}

/** The server's prices, or the copy saved on this phone when offline. */
export async function fetchPrices(): Promise<PriceSnapshot> {
  try {
    const res = await onlineFetch("/api/prices", { cache: "no-store" });
    const snapshot = res.ok ? parseSnapshot(await res.json()) : null;
    if (!snapshot) throw new Error("Couldn’t load prices. Try again in a moment.");
    void writeLocal("prices", snapshot);
    return snapshot;
  } catch (error) {
    const saved = parseSnapshot(await readLocal("prices"));
    if (saved) return saved;
    throw error;
  }
}

/** Read every out-of-date price. Resolves to how many pages couldn't be read. */
export async function updatePrices(onProgress: (done: number, total: number) => void): Promise<number> {
  const failed: string[] = [];
  for (;;) {
    const res = await onlineFetch("/api/prices", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ skip: failed }),
    });
    if (!res.ok) throw new Error("Couldn’t update prices. Try again in a moment.");
    const step = (await res.json()) as RefreshStep;
    failed.push(...step.failed);
    onProgress(step.total - step.remaining, step.total);
    // Many failures in a row: the source is down or has turned us away.
    if (step.remaining <= 0 || failed.length >= 12) return failed.length + Math.max(0, step.remaining);
  }
}
