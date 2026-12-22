"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  SHOPPING_OP_LIMIT,
  SHOPPING_QUEUE_KEY,
  fetchShoppingList,
  hasSyncedShoppingList,
  loadAisleOrder,
  loadAisleOverrides,
  loadCustomAisles,
  loadShoppingItems,
  saveAisleOrder,
  saveAisleOverrides,
  saveCustomAisles,
  markShoppingListSynced,
  mergeShoppingLists,
  newShoppingItem,
  postShoppingListOp,
  saveShoppingItems,
  shoppingListsEqual,
  SHOPPING_LIST_STORAGE_KEY,
  type RemovedShoppingItem,
  type ShoppingItem,
  type ShoppingListOp,
  type ShoppingSnapshot,
} from "@/lib/shopping-list";
import { OpQueue } from "@/lib/op-queue";
import { syncStatus } from "@/lib/sync-status";
import { recordShoppingHistory } from "@/lib/shopping-history";
import {
  MAX_CUSTOM_AISLES,
  aisleKey,
  cleanAisleLabel,
  cleanKeywords,
  guessAisle,
  newCustomAisleId,
  normalizeAisleOrder,
  type AisleId,
  type AisleOverrides,
  type CustomAisle,
  type CustomAisleId,
} from "@/lib/aisles";

/** What deleting a household aisle took away, so Undo can put it all back. */
export type DeletedAisle = {
  aisle: CustomAisle;
  /** aisleKey()s of the item names that were sent to it. */
  names: string[];
  order: AisleId[];
};

interface ShoppingListContextValue {
  items: ShoppingItem[];
  /** Household corrections to the built-in aisle guess. */
  aisleOverrides: AisleOverrides;
  setAisle: (name: string, aisle: AisleId) => void;
  /** Household walk order through the shop; every aisle exactly once. */
  aisleOrder: AisleId[];
  setAisleOrder: (order: AisleId[]) => void;
  /** Aisles the household added, oldest first. */
  customAisles: CustomAisle[];
  /**
   * Add an aisle (just before Other). `names` are exact items to send there;
   * `keywords` catch anything whose name contains them.
   */
  addCustomAisle: (label: string, keywords: string[], names: string[]) => CustomAisle | null;
  /** Rename an aisle, replace its keywords and send more items to it. */
  updateCustomAisle: (aisle: CustomAisle, names: string[]) => void;
  deleteCustomAisle: (id: CustomAisleId) => DeletedAisle | null;
  restoreCustomAisle: (deleted: DeletedAisle) => void;
  /** Items still to buy (unticked). */
  itemCount: number;
  listOpen: boolean;
  openList: () => void;
  closeList: () => void;
  toggleList: () => void;
  addItem: (input: Omit<ShoppingItem, "id" | "checked">) => void;
  addItems: (inputs: Omit<ShoppingItem, "id" | "checked">[]) => void;
  removeItem: (id: string) => RemovedShoppingItem[];
  setChecked: (id: string, checked: boolean) => void;
  clearChecked: () => RemovedShoppingItem[];
  restoreItems: (removed: RemovedShoppingItem[]) => void;
  /** Move an item so it sits at `toIndex` in the full list order. */
  moveItem: (id: string, toIndex: number) => void;
  removeByRecipe: (recipeId: string) => void;
  removeByRecipeName: (recipeId: string, name: string) => void;
  updateItemQtys: (updates: { id: string; qty: string }[]) => void;
  clearAll: () => RemovedShoppingItem[];
}

function collectRemoved(
  items: ShoppingItem[],
  remove: (item: ShoppingItem) => boolean,
): RemovedShoppingItem[] {
  const removed: RemovedShoppingItem[] = [];
  items.forEach((item, index) => {
    if (remove(item)) removed.push({ item, index });
  });
  return removed;
}

const ShoppingListContext = createContext<ShoppingListContextValue | null>(null);

export function ShoppingListProvider({
  children,
  initialItems = [],
}: {
  children: React.ReactNode;
  initialItems?: ShoppingItem[];
}) {
  const [items, setItems] = useState<ShoppingItem[]>(initialItems);
  const [aisleOverrides, setAisleOverrides] = useState<AisleOverrides>({});
  const overridesRef = useRef<AisleOverrides>({});
  // The stored order may lack aisles (new ones, or none saved yet); the
  // exposed order is always normalised against the current custom aisles.
  const [rawAisleOrder, setRawAisleOrder] = useState<AisleId[]>([]);
  const aisleOrderRef = useRef<AisleId[]>([]);
  const [customAisles, setCustomAisles] = useState<CustomAisle[]>([]);
  const customAislesRef = useRef<CustomAisle[]>([]);
  const aisleOrder = useMemo(
    () => normalizeAisleOrder(rawAisleOrder, customAisles),
    [rawAisleOrder, customAisles],
  );
  const [listOpen, setListOpen] = useState(false);
  const itemsRef = useRef(items);

  const persist = useCallback((next: ShoppingItem[]) => {
    if (shoppingListsEqual(itemsRef.current, next)) return;
    itemsRef.current = next;
    setItems(next);
    saveShoppingItems(next);
  }, []);

  const persistOverrides = useCallback((next: AisleOverrides) => {
    if (JSON.stringify(overridesRef.current) === JSON.stringify(next)) return;
    overridesRef.current = next;
    setAisleOverrides(next);
    saveAisleOverrides(next);
  }, []);

  const persistAisleOrder = useCallback((next: AisleId[]) => {
    if (aisleOrderRef.current.join() === next.join()) return;
    aisleOrderRef.current = next;
    setRawAisleOrder(next);
    saveAisleOrder(next);
  }, []);

  const persistCustomAisles = useCallback((next: CustomAisle[]) => {
    if (JSON.stringify(customAislesRef.current) === JSON.stringify(next)) return;
    customAislesRef.current = next;
    setCustomAisles(next);
    saveCustomAisles(next);
  }, []);

  const applySnapshot = useCallback(
    (snapshot: ShoppingSnapshot) => {
      persist(snapshot.items);
      if (snapshot.customAisles) persistCustomAisles(snapshot.customAisles);
      if (snapshot.aisleOverrides) persistOverrides(snapshot.aisleOverrides);
      if (snapshot.aisleOrder) persistAisleOrder(snapshot.aisleOrder);
    },
    [persist, persistOverrides, persistAisleOrder, persistCustomAisles],
  );

  const [queue] = useState(
    () =>
      new OpQueue<ShoppingListOp, ShoppingSnapshot>({
        storageKey: SHOPPING_QUEUE_KEY,
        onSize: (size) => syncStatus.setQueueSize(SHOPPING_QUEUE_KEY, size),
        onRefused: () =>
          syncStatus.update({ refused: syncStatus.getState().refused + 1 }),
        send: async (op) => {
          const next = await postShoppingListOp(op);
          markShoppingListSynced();
          return next;
        },
        onDrained: applySnapshot,
      }),
  );

  const sendOp = useCallback((op: ShoppingListOp) => queue.enqueue(op), [queue]);

  const sendAdd = useCallback(
    (added: ShoppingItem[]) => {
      for (let i = 0; i < added.length; i += SHOPPING_OP_LIMIT) {
        sendOp({ op: "add", items: added.slice(i, i + SHOPPING_OP_LIMIT) });
      }
    },
    [sendOp],
  );

  const sendRemove = useCallback(
    (removed: RemovedShoppingItem[]) => {
      const ids = removed.map(({ item }) => item.id);
      for (let i = 0; i < ids.length; i += SHOPPING_OP_LIMIT) {
        sendOp({ op: "remove", ids: ids.slice(i, i + SHOPPING_OP_LIMIT) });
      }
    },
    [sendOp],
  );

  const pull = useCallback(async () => {
    await queue.flush();
    // Unsent changes are only in the local list; don't overwrite them.
    if (queue.size > 0) return;
    const { version } = queue;
    try {
      const remote = await fetchShoppingList();
      // Changed here meanwhile: this answer may predate that change.
      if (queue.version !== version || queue.size > 0) return;
      if (hasSyncedShoppingList()) {
        applySnapshot(remote);
        return;
      }
      const merged = mergeShoppingLists(itemsRef.current, remote.items);
      markShoppingListSynced();
      applySnapshot({ ...remote, items: merged.items });
      sendAdd(merged.toUpload);
    } catch {
      // Stay on the cached list when offline.
    }
  }, [applySnapshot, queue, sendAdd]);

  useEffect(() => {
    persist(loadShoppingItems());
    persistCustomAisles(loadCustomAisles());
    persistOverrides(loadAisleOverrides());
    persistAisleOrder(loadAisleOrder());
    void pull();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    function onVisibility() {
      if (document.visibilityState === "visible") void pull();
    }
    function onStorage(e: StorageEvent) {
      if (e.key !== SHOPPING_LIST_STORAGE_KEY) return;
      const next = loadShoppingItems();
      itemsRef.current = next;
      setItems(next);
    }
    window.addEventListener("focus", pull);
    window.addEventListener("online", pull);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("focus", pull);
      window.removeEventListener("online", pull);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("storage", onStorage);
    };
  }, [pull]);

  useEffect(() => {
    if (!listOpen) return;
    void pull();
    const id = window.setInterval(() => void pull(), 8000);
    return () => window.clearInterval(id);
  }, [listOpen, pull]);

  const addItem = useCallback(
    (input: Omit<ShoppingItem, "id" | "checked">) => {
      const name = input.name.trim();
      if (!name) return;
      const item = newShoppingItem({ ...input, name });
      recordShoppingHistory(item.name, item.qty);
      persist([...itemsRef.current, item]);
      sendOp({ op: "add", items: [item] });
    },
    [persist, sendOp],
  );

  const addItems = useCallback(
    (inputs: Omit<ShoppingItem, "id" | "checked">[]) => {
      const next = inputs
        .map((input) => ({ ...input, name: input.name.trim() }))
        .filter((input) => input.name)
        .map((input) => newShoppingItem(input));
      if (!next.length) return;
      for (const item of next) recordShoppingHistory(item.name, item.qty);
      persist([...itemsRef.current, ...next]);
      sendAdd(next);
    },
    [persist, sendAdd],
  );

  const removeItem = useCallback(
    (id: string) => {
      const removed = collectRemoved(itemsRef.current, (item) => item.id === id);
      if (!removed.length) return removed;
      persist(itemsRef.current.filter((item) => item.id !== id));
      sendOp({ op: "remove", ids: [id] });
      return removed;
    },
    [persist, sendOp],
  );

  const setChecked = useCallback(
    (id: string, checked: boolean) => {
      let changed = false;
      const next = itemsRef.current.map((item) => {
        if (item.id !== id || item.checked === checked) return item;
        changed = true;
        return { ...item, checked };
      });
      if (!changed) return;
      persist(next);
      sendOp({ op: "setChecked", id, checked });
    },
    [persist, sendOp],
  );

  const clearChecked = useCallback(() => {
    const removed = collectRemoved(itemsRef.current, (item) => item.checked);
    if (!removed.length) return removed;
    persist(itemsRef.current.filter((item) => !item.checked));
    sendRemove(removed);
    return removed;
  }, [persist, sendRemove]);

  /** Undo: put removed items back at their old positions. */
  const restoreItems = useCallback(
    (removed: RemovedShoppingItem[]) => {
      const present = new Set(itemsRef.current.map((item) => item.id));
      const toRestore = removed
        .filter(({ item }) => !present.has(item.id))
        .sort((a, b) => a.index - b.index);
      if (!toRestore.length) return;
      const next = [...itemsRef.current];
      for (const { item, index } of toRestore) {
        next.splice(Math.min(index, next.length), 0, item);
      }
      persist(next);
      sendAdd(toRestore.map(({ item }) => item));
      // The server appends adds; send the full order so they land back in place.
      sendOp({ op: "reorder", ids: next.map((item) => item.id) });
    },
    [persist, sendAdd, sendOp],
  );

  const moveItem = useCallback(
    (id: string, toIndex: number) => {
      const current = itemsRef.current;
      const from = current.findIndex((item) => item.id === id);
      if (from < 0) return;
      const to = Math.max(0, Math.min(toIndex, current.length - 1));
      if (from === to) return;
      const next = [...current];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      persist(next);
      sendOp({ op: "reorder", ids: next.map((item) => item.id) });
    },
    [persist, sendOp],
  );

  const removeByRecipe = useCallback(
    (recipeId: string) => {
      persist(itemsRef.current.filter((item) => item.recipeId !== recipeId));
      sendOp({ op: "removeByRecipe", recipeId });
    },
    [persist, sendOp],
  );

  const removeByRecipeName = useCallback(
    (recipeId: string, name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      persist(
        itemsRef.current.filter(
          (item) => !(item.recipeId === recipeId && item.name.trim() === trimmed),
        ),
      );
      sendOp({ op: "removeByRecipeName", recipeId, name: trimmed });
    },
    [persist, sendOp],
  );

  const updateItemQtys = useCallback(
    (updates: { id: string; qty: string }[]) => {
      if (!updates.length) return;
      const byId = new Map(
        updates.map((u) => [u.id, u.qty.trim().slice(0, 8)] as const),
      );
      let changed = false;
      const next = itemsRef.current.map((item) => {
        if (!byId.has(item.id)) return item;
        const qty = byId.get(item.id)!;
        if (item.qty === qty) return item;
        changed = true;
        return { ...item, qty };
      });
      if (!changed) return;
      for (const item of next) {
        if (byId.has(item.id)) recordShoppingHistory(item.name, item.qty);
      }
      persist(next);
      sendOp({
        op: "updateQtys",
        updates: [...byId.entries()].map(([id, qty]) => ({ id, qty })),
      });
    },
    [persist, sendOp],
  );

  const clearAll = useCallback(() => {
    const removed = collectRemoved(itemsRef.current, () => true);
    if (!removed.length) return removed;
    persist([]);
    sendRemove(removed);
    return removed;
  }, [persist, sendRemove]);

  const itemCount = useMemo(
    () => items.reduce((n, item) => (item.checked ? n : n + 1), 0),
    [items],
  );

  const setAisle = useCallback(
    (name: string, aisle: AisleId) => {
      const key = aisleKey(name);
      if (!key) return;
      const next = { ...overridesRef.current };
      // Same rule as the server: matching the guess needs no override.
      if (aisle === guessAisle(name, customAislesRef.current)) delete next[key];
      else next[key] = aisle;
      persistOverrides(next);
      sendOp({ op: "setAisle", name, aisle });
    },
    [persistOverrides, sendOp],
  );

  const setAisleOrder = useCallback(
    (order: AisleId[]) => {
      const custom = customAislesRef.current;
      const next = normalizeAisleOrder(order, custom);
      if (next.join() === normalizeAisleOrder(aisleOrderRef.current, custom).join()) return;
      persistAisleOrder(next);
      sendOp({ op: "setAisleOrder", order: next });
    },
    [persistAisleOrder, sendOp],
  );

  /** Point each name at the aisle (optimistic; the server does the same). */
  const assignNames = useCallback(
    (names: string[], aisle: AisleId) => {
      const next = { ...overridesRef.current };
      for (const name of names) {
        const key = aisleKey(name);
        if (key) next[key] = aisle;
      }
      persistOverrides(next);
    },
    [persistOverrides],
  );

  const addCustomAisle = useCallback(
    (label: string, keywords: string[], names: string[]) => {
      const clean = cleanAisleLabel(label);
      if (!clean || customAislesRef.current.length >= MAX_CUSTOM_AISLES) return null;
      const aisle: CustomAisle = {
        id: newCustomAisleId(),
        label: clean,
        keywords: cleanKeywords(keywords),
      };
      persistCustomAisles([...customAislesRef.current, aisle]);
      assignNames(names, aisle.id);
      sendOp({ op: "addAisle", aisle, names });
      return aisle;
    },
    [assignNames, persistCustomAisles, sendOp],
  );

  const updateCustomAisle = useCallback(
    (input: CustomAisle, names: string[]) => {
      const label = cleanAisleLabel(input.label);
      if (!label || !customAislesRef.current.some((a) => a.id === input.id)) return;
      const aisle: CustomAisle = { ...input, label, keywords: cleanKeywords(input.keywords) };
      persistCustomAisles(customAislesRef.current.map((a) => (a.id === aisle.id ? aisle : a)));
      assignNames(names, aisle.id);
      sendOp({ op: "updateAisle", aisle, names });
    },
    [assignNames, persistCustomAisles, sendOp],
  );

  const deleteCustomAisle = useCallback(
    (id: CustomAisleId) => {
      const aisle = customAislesRef.current.find((a) => a.id === id);
      if (!aisle) return null;
      const deleted: DeletedAisle = {
        aisle,
        names: Object.keys(overridesRef.current).filter(
          (key) => overridesRef.current[key] === id,
        ),
        order: normalizeAisleOrder(aisleOrderRef.current, customAislesRef.current),
      };
      const overrides = { ...overridesRef.current };
      for (const key of deleted.names) delete overrides[key];
      persistOverrides(overrides);
      persistCustomAisles(customAislesRef.current.filter((a) => a.id !== id));
      sendOp({ op: "deleteAisle", id });
      return deleted;
    },
    [persistCustomAisles, persistOverrides, sendOp],
  );

  const restoreCustomAisle = useCallback(
    (deleted: DeletedAisle) => {
      const { aisle, names, order } = deleted;
      if (!customAislesRef.current.some((a) => a.id === aisle.id)) {
        persistCustomAisles([...customAislesRef.current, aisle]);
      }
      assignNames(names, aisle.id);
      persistAisleOrder(order);
      sendOp({ op: "addAisle", aisle, names });
      sendOp({ op: "setAisleOrder", order });
    },
    [assignNames, persistAisleOrder, persistCustomAisles, sendOp],
  );

  const openList = useCallback(() => setListOpen(true), []);
  const closeList = useCallback(() => setListOpen(false), []);
  const toggleList = useCallback(() => setListOpen((open) => !open), []);

  const value = useMemo(
    () => ({
      items,
      aisleOverrides,
      setAisle,
      aisleOrder,
      setAisleOrder,
      customAisles,
      addCustomAisle,
      updateCustomAisle,
      deleteCustomAisle,
      restoreCustomAisle,
      itemCount,
      listOpen,
      openList,
      closeList,
      toggleList,
      addItem,
      addItems,
      removeItem,
      setChecked,
      clearChecked,
      restoreItems,
      moveItem,
      removeByRecipe,
      removeByRecipeName,
      updateItemQtys,
      clearAll,
    }),
    [
      items,
      aisleOverrides,
      setAisle,
      aisleOrder,
      setAisleOrder,
      customAisles,
      addCustomAisle,
      updateCustomAisle,
      deleteCustomAisle,
      restoreCustomAisle,
      itemCount,
      listOpen,
      openList,
      closeList,
      toggleList,
      addItem,
      addItems,
      removeItem,
      setChecked,
      clearChecked,
      restoreItems,
      moveItem,
      removeByRecipe,
      removeByRecipeName,
      updateItemQtys,
      clearAll,
    ],
  );

  return (
    <ShoppingListContext.Provider value={value}>
      {children}
    </ShoppingListContext.Provider>
  );
}

export function useShoppingList() {
  const ctx = useContext(ShoppingListContext);
  if (!ctx) {
    throw new Error("useShoppingList must be used within ShoppingListProvider");
  }
  return ctx;
}
