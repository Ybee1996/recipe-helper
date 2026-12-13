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
  fetchShoppingList,
  hasSyncedShoppingList,
  loadAisleOrder,
  loadAisleOverrides,
  loadShoppingItems,
  saveAisleOrder,
  saveAisleOverrides,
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
import { recordShoppingHistory } from "@/lib/shopping-history";
import {
  DEFAULT_AISLE_ORDER,
  aisleKey,
  classifyAisle,
  normalizeAisleOrder,
  type AisleId,
  type AisleOverrides,
} from "@/lib/aisles";

interface ShoppingListContextValue {
  items: ShoppingItem[];
  /** Household corrections to the built-in aisle guess. */
  aisleOverrides: AisleOverrides;
  setAisle: (name: string, aisle: AisleId) => void;
  /** Household walk order through the shop; every aisle exactly once. */
  aisleOrder: AisleId[];
  setAisleOrder: (order: AisleId[]) => void;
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
  const [aisleOrder, setAisleOrderState] = useState<AisleId[]>(DEFAULT_AISLE_ORDER);
  const aisleOrderRef = useRef<AisleId[]>(DEFAULT_AISLE_ORDER);
  const [listOpen, setListOpen] = useState(false);
  const itemsRef = useRef(items);
  const pendingRef = useRef(0);
  const queueRef = useRef(Promise.resolve());
  const retryRef = useRef<ShoppingListOp[]>([]);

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
    setAisleOrderState(next);
    saveAisleOrder(next);
  }, []);

  const applySnapshot = useCallback(
    (snapshot: ShoppingSnapshot) => {
      persist(snapshot.items);
      if (snapshot.aisleOverrides) persistOverrides(snapshot.aisleOverrides);
      if (snapshot.aisleOrder) persistAisleOrder(snapshot.aisleOrder);
    },
    [persist, persistOverrides, persistAisleOrder],
  );

  const sendOp = useCallback(
    (op: ShoppingListOp) => {
      pendingRef.current++;
      queueRef.current = queueRef.current.then(async () => {
        try {
          const next = await postShoppingListOp(op);
          markShoppingListSynced();
          if (pendingRef.current === 1) applySnapshot(next);
        } catch {
          retryRef.current.push(op);
        } finally {
          pendingRef.current--;
        }
      });
    },
    [applySnapshot],
  );

  const pull = useCallback(async () => {
    if (pendingRef.current > 0) return;
    try {
      if (retryRef.current.length) {
        const retries = retryRef.current.splice(0);
        for (const op of retries) {
          try {
            await postShoppingListOp(op);
          } catch {
            retryRef.current.push(op);
            return;
          }
        }
      }
      const remote = await fetchShoppingList();
      if (pendingRef.current > 0) return;
      if (remote.aisleOverrides) persistOverrides(remote.aisleOverrides);
      if (remote.aisleOrder) persistAisleOrder(remote.aisleOrder);
      if (!hasSyncedShoppingList()) {
        const merged = mergeShoppingLists(itemsRef.current, remote.items);
        markShoppingListSynced();
        persist(merged.items);
        if (merged.toUpload.length) sendOp({ op: "add", items: merged.toUpload });
        return;
      }
      persist(remote.items);
    } catch {
      // Stay on the cached list when offline.
    }
  }, [persist, persistOverrides, persistAisleOrder, sendOp]);

  useEffect(() => {
    persist(loadShoppingItems());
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
      if (e.key !== SHOPPING_LIST_STORAGE_KEY || pendingRef.current > 0) return;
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
      sendOp({ op: "add", items: next });
    },
    [persist, sendOp],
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
    sendOp({ op: "clearChecked" });
    return removed;
  }, [persist, sendOp]);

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
      sendOp({ op: "add", items: toRestore.map(({ item }) => item) });
      // The server appends adds; send the full order so they land back in place.
      sendOp({ op: "reorder", ids: next.map((item) => item.id) });
    },
    [persist, sendOp],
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
    sendOp({ op: "clearAll" });
    return removed;
  }, [persist, sendOp]);

  const itemCount = useMemo(
    () => items.reduce((n, item) => (item.checked ? n : n + 1), 0),
    [items],
  );

  const setAisle = useCallback(
    (name: string, aisle: AisleId) => {
      const key = aisleKey(name);
      if (!key) return;
      const next = { ...overridesRef.current };
      // Same rule as the server: matching the built-in guess needs no override.
      if (aisle === classifyAisle(name)) delete next[key];
      else next[key] = aisle;
      persistOverrides(next);
      sendOp({ op: "setAisle", name, aisle });
    },
    [persistOverrides, sendOp],
  );

  const setAisleOrder = useCallback(
    (order: AisleId[]) => {
      const next = normalizeAisleOrder(order);
      if (next.join() === aisleOrderRef.current.join()) return;
      persistAisleOrder(next);
      sendOp({ op: "setAisleOrder", order: next });
    },
    [persistAisleOrder, sendOp],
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
