import {
  DEFAULT_AISLE_ORDER,
  isAisleId,
  normalizeAisleOrder,
  type AisleId,
  type AisleOverrides,
} from "./aisles";

export interface ShoppingItem {
  id: string;
  name: string;
  qty: string;
  recipeId?: string;
  recipeTitle?: string;
  checked: boolean;
}

/** A removed item and where it sat, so undo can put it back. */
export type RemovedShoppingItem = { item: ShoppingItem; index: number };

export type ShoppingQtyUpdate = { id: string; qty: string };

export type ShoppingListOp =
  | { op: "add"; items: ShoppingItem[] }
  | { op: "remove"; ids: string[] }
  /** Full list order, top to bottom. Ids not listed keep their place after these. */
  | { op: "reorder"; ids: string[] }
  | { op: "setChecked"; id: string; checked: boolean }
  /** Remember (household-wide) which aisle an item name belongs in. */
  | { op: "setAisle"; name: string; aisle: AisleId }
  /** Household walk order through the shop, first aisle first. */
  | { op: "setAisleOrder"; order: AisleId[] }
  | { op: "updateQtys"; updates: ShoppingQtyUpdate[] }
  | { op: "removeByRecipe"; recipeId: string }
  | { op: "removeByRecipeName"; recipeId: string; name: string }
  | { op: "clearChecked" }
  | { op: "clearAll" };

export const SHOPPING_LIST_STORAGE_KEY = "recipe-box-shopping-list";
const AISLE_OVERRIDES_KEY = "recipe-box-aisle-overrides";
const AISLE_ORDER_KEY = "recipe-box-aisle-order";

/** What the server sends back: the list plus the household's aisle corrections. */
export type ShoppingSnapshot = {
  items: ShoppingItem[];
  /** Missing when talking to a server that predates aisles. */
  aisleOverrides?: AisleOverrides;
  /** Missing when talking to a server that predates custom aisle order. */
  aisleOrder?: AisleId[];
};
const SYNCED_KEY = "recipe-box-shopping-list-synced";

export function loadShoppingItems(): ShoppingItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(SHOPPING_LIST_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isShoppingItem);
  } catch {
    return [];
  }
}

export function saveShoppingItems(items: ShoppingItem[]): void {
  localStorage.setItem(SHOPPING_LIST_STORAGE_KEY, JSON.stringify(items));
}

export function parseAisleOverrides(value: unknown): AisleOverrides {
  const out: AisleOverrides = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [key, aisle] of Object.entries(value)) {
    if (key && key.length <= 80 && isAisleId(aisle)) out[key] = aisle;
  }
  return out;
}

export function loadAisleOverrides(): AisleOverrides {
  if (typeof window === "undefined") return {};
  try {
    return parseAisleOverrides(JSON.parse(localStorage.getItem(AISLE_OVERRIDES_KEY) ?? "{}"));
  } catch {
    return {};
  }
}

export function saveAisleOverrides(overrides: AisleOverrides): void {
  localStorage.setItem(AISLE_OVERRIDES_KEY, JSON.stringify(overrides));
}

export function loadAisleOrder(): AisleId[] {
  if (typeof window === "undefined") return DEFAULT_AISLE_ORDER;
  try {
    const raw = localStorage.getItem(AISLE_ORDER_KEY);
    return normalizeAisleOrder(raw ? JSON.parse(raw) : null);
  } catch {
    return DEFAULT_AISLE_ORDER;
  }
}

export function saveAisleOrder(order: AisleId[]): void {
  localStorage.setItem(AISLE_ORDER_KEY, JSON.stringify(order));
}

export function clearShoppingList(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(SHOPPING_LIST_STORAGE_KEY);
}

export function hasSyncedShoppingList(): boolean {
  if (typeof window === "undefined") return false;
  return localStorage.getItem(SYNCED_KEY) === "1";
}

export function markShoppingListSynced(): void {
  localStorage.setItem(SYNCED_KEY, "1");
}

export function isShoppingItem(value: unknown): value is ShoppingItem {
  if (!value || typeof value !== "object") return false;
  const item = value as ShoppingItem;
  return (
    typeof item.id === "string" &&
    item.id.length > 0 &&
    item.id.length <= 80 &&
    typeof item.name === "string" &&
    typeof item.qty === "string" &&
    typeof item.checked === "boolean" &&
    (item.recipeId === undefined || typeof item.recipeId === "string") &&
    (item.recipeTitle === undefined || typeof item.recipeTitle === "string")
  );
}

function newItemId(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return uuid;
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function newShoppingItem(
  input: Omit<ShoppingItem, "id" | "checked">,
): ShoppingItem {
  return {
    ...input,
    id: newItemId(),
    checked: false,
  };
}

export function shoppingListsEqual(a: ShoppingItem[], b: ShoppingItem[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function itemKey(item: ShoppingItem): string {
  return `${item.recipeId ?? ""}|${item.name.trim().toLowerCase()}|${item.qty.trim().toLowerCase()}`;
}

/** Union remote with local-only items. Same-id and same-content rows stay on the server copy. */
export function mergeShoppingLists(
  local: ShoppingItem[],
  remote: ShoppingItem[],
): { items: ShoppingItem[]; toUpload: ShoppingItem[] } {
  const remoteIds = new Set(remote.map((item) => item.id));
  const remoteKeys = new Set(remote.map(itemKey));
  const toUpload: ShoppingItem[] = [];
  for (const item of local) {
    if (remoteIds.has(item.id) || remoteKeys.has(itemKey(item))) continue;
    remoteIds.add(item.id);
    remoteKeys.add(itemKey(item));
    toUpload.push(item);
  }
  return { items: [...remote, ...toUpload], toUpload };
}

function parseSnapshot(value: unknown): ShoppingSnapshot {
  if (!value || typeof value !== "object") return { items: [] };
  const { items, aisleOverrides, aisleOrder } = value as {
    items?: unknown;
    aisleOverrides?: unknown;
    aisleOrder?: unknown;
  };
  return {
    items: Array.isArray(items) ? items.filter(isShoppingItem) : [],
    aisleOverrides:
      aisleOverrides === undefined ? undefined : parseAisleOverrides(aisleOverrides),
    aisleOrder: aisleOrder === undefined ? undefined : normalizeAisleOrder(aisleOrder),
  };
}

export async function fetchShoppingList(): Promise<ShoppingSnapshot> {
  const res = await fetch("/api/shopping-list", { cache: "no-store" });
  if (!res.ok) throw new Error("Could not load shopping list");
  return parseSnapshot(await res.json());
}

export async function postShoppingListOp(
  op: ShoppingListOp,
): Promise<ShoppingSnapshot> {
  const res = await fetch("/api/shopping-list", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    body: JSON.stringify(op),
  });
  if (!res.ok) throw new Error("Could not save shopping list");
  return parseSnapshot(await res.json());
}
