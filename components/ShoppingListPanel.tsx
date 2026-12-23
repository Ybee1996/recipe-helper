"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useShoppingList } from "@/components/ShoppingListProvider";
import {
  matchShoppingHistory,
  type ShoppingHistoryEntry,
} from "@/lib/shopping-history";
import type { RemovedShoppingItem, ShoppingItem } from "@/lib/shopping-list";
import {
  aisleFor,
  aisleKey,
  aisleLabel,
  defaultAisleOrder,
  isDefaultAisleOrder,
  type AisleId,
  type CustomAisleId,
} from "@/lib/aisles";
import { AisleOrderEditor } from "./AisleOrderEditor";
import type { AisleCandidate } from "./AisleForm";

export const SHOPPING_LIST_TITLE_ID = "shopping-list-title";
const SUGGEST_LIST_ID = "shopping-suggest-list";
const TICKED_TITLE_ID = "shopping-ticked-title";
const UNDO_MS = 5000;
/** How long the list holds still after the last touch before ticked rows move. */
const SETTLE_MS = 1500;
/** A second tap on the same row this soon is a bounce, not a change of mind. */
const REPEAT_TAP_MS = 350;

const REORDER_HINT_ID = "shopping-reorder-hint";
const AUTOSCROLL_EDGE_PX = 56;
const AUTOSCROLL_MAX_PX = 14;
const REORDER_SHIFT_MS = 150;

type UndoState = { key: number; message: string; undo: () => void };

/** One aisle header or to-buy row, as laid out when a drag starts. */
type FlowEntry = {
  key: string;
  kind: "header" | "row";
  aisle: AisleId;
  id?: string;
  /** Box in scroll-content coordinates. */
  top: number;
  height: number;
};

/** What headers and rows need to render a reorder drag. */
type ReorderView = { id: string; dy: number; offsets: Record<string, number> };

type ReorderMeta = {
  id: string;
  pointerId: number;
  layout: string;
  flow: FlowEntry[];
  from: number;
  /** Where the dragged row would land among the other entries. */
  insertAt: number;
  moved: boolean;
  startY: number;
  lastY: number;
  startScroll: number;
  /** Scroll limit when the drag began; the moving row mustn't stretch it. */
  maxScroll: number;
  frame: number;
};

/** Props a to-buy row gets for its handle (drag to move, tap to change aisle). */
type ReorderHandle = {
  offset: number;
  active: boolean;
  shifting: boolean;
  aisle: AisleId;
  aisleLabel: string;
  /** Every aisle in walk order, for the picker. */
  aisleChoices: { id: AisleId; label: string }[];
  pickerOpen: boolean;
  onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => void;
  onPointerMove: (e: React.PointerEvent<HTMLButtonElement>) => void;
  onPointerEnd: (e: React.PointerEvent<HTMLButtonElement>, cancelled: boolean) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => void;
  onClick: () => void;
  onPick: (aisle: AisleId) => void;
  onPickerClose: () => void;
};

/** Pixels a press must travel before it counts as a drag rather than a tap. */
const DRAG_START_PX = 5;

const DISPLAY_FONT = "var(--font-display), Georgia, serif";

export function ShoppingListPanel({ onNavigate }: { onNavigate?: () => void }) {
  const {
    items,
    addItem,
    removeItem,
    setChecked,
    clearChecked,
    restoreItems,
    moveItem,
    clearAll,
    aisleOverrides,
    setAisle,
    aisleOrder,
    setAisleOrder,
    customAisles,
    addCustomAisle,
    updateCustomAisle,
    deleteCustomAisle,
    restoreCustomAisle,
  } = useShoppingList();
  const [arranging, setArranging] = useState(false);
  const arrangeButtonRef = useRef<HTMLButtonElement>(null);
  const [name, setName] = useState("");
  const [qty, setQty] = useState("");
  const [highlight, setHighlight] = useState(-1);
  const [suggestDismissed, setSuggestDismissed] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const blurTimer = useRef<number>(0);

  const [undo, setUndo] = useState<UndoState | null>(null);

  const total = items.length;
  const { held, toggleInPlace, pauseSettle } = useHeldRows(setChecked);
  const toBuy = useMemo(
    () => items.filter((item) => !(held.get(item.id) ?? item.checked)),
    [items, held],
  );
  const ticked = useMemo(
    () => items.filter((item) => held.get(item.id) ?? item.checked),
    [items, held],
  );

  const labelOf = useCallback((id: AisleId) => aisleLabel(id, customAisles), [customAisles]);
  /** Every aisle in walk order, for the aisle picker. */
  const aisleChoices = useMemo(
    () => aisleOrder.map((id) => ({ id, label: labelOf(id) })),
    [aisleOrder, labelOf],
  );

  /** To-buy items grouped into aisles, in shop order; empty aisles left out. */
  const sections = useMemo(() => {
    const byAisle = new Map<AisleId, ShoppingItem[]>();
    for (const item of toBuy) {
      const aisle = aisleFor(item.name, aisleOverrides, customAisles);
      const list = byAisle.get(aisle);
      if (list) list.push(item);
      else byAisle.set(aisle, [item]);
    }
    return aisleOrder
      .filter((id) => byAisle.has(id))
      .map((id) => ({ id, label: labelOf(id), items: byAisle.get(id)! }));
  }, [toBuy, aisleOverrides, aisleOrder, customAisles, labelOf]);

  const aisleCounts = useMemo(
    () =>
      Object.fromEntries(sections.map((s) => [s.id, s.items.length])) as Partial<
        Record<AisleId, number>
      >,
    [sections],
  );

  function openArrange() {
    setPickerFor(null);
    setArranging(true);
  }

  function closeArrange() {
    setArranging(false);
    requestAnimationFrame(() => {
      const target =
        arrangeButtonRef.current ?? document.getElementById(SHOPPING_LIST_TITLE_ID);
      target?.focus();
    });
  }

  function resetAisleOrder() {
    const previous = aisleOrder;
    setAisleOrder(defaultAisleOrder(customAisles));
    offerUndo("Aisle order reset", () => setAisleOrder(previous));
  }

  /** To-buy items the new-aisle form can move, one per name. */
  const aisleCandidates = useMemo(() => {
    const seen = new Set<string>();
    const out: AisleCandidate[] = [];
    for (const section of sections) {
      for (const item of section.items) {
        const key = aisleKey(item.name);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        out.push({ name: item.name, aisleId: section.id, aisleLabel: section.label });
      }
    }
    return out;
  }, [sections]);

  function createAisle(label: string, keywords: string[], names: string[]): AisleId | null {
    const aisle = addCustomAisle(label, keywords, names);
    if (!aisle) return null;
    const count = names.length;
    offerUndo(
      count
        ? `Added ${aisle.label} with ${count} item${count === 1 ? "" : "s"}`
        : `Added ${aisle.label}`,
      () => deleteCustomAisle(aisle.id),
    );
    return aisle.id;
  }

  function deleteAisle(id: CustomAisleId) {
    const deleted = deleteCustomAisle(id);
    if (!deleted) return;
    offerUndo(`Deleted ${deleted.aisle.label}`, () => restoreCustomAisle(deleted));
  }

  function offerUndo(message: string, undoAction: () => void) {
    setUndo({ key: Date.now(), message, undo: undoAction });
  }

  function offerRestore(message: string, removed: RemovedShoppingItem[]) {
    if (!removed.length) return;
    offerUndo(message, () => restoreItems(removed));
  }

  function handleRemove(item: ShoppingItem) {
    offerRestore(`Removed ${item.name}`, removeItem(item.id));
  }

  function handleClearChecked() {
    const removed = clearChecked();
    offerRestore(`Cleared ${removed.length} ticked item${removed.length === 1 ? "" : "s"}`, removed);
  }

  function handleClearAll() {
    const removed = clearAll();
    offerRestore(`Cleared ${removed.length} item${removed.length === 1 ? "" : "s"}`, removed);
  }

  function handleUndo() {
    undo?.undo();
    setUndo(null);
  }

  const dismissUndo = useCallback(() => setUndo(null), []);

  // ---- Reorder & aisles (drag handle, tap for aisle picker, keyboard) -------
  const scrollRef = useRef<HTMLDivElement>(null);
  const reorderMeta = useRef<ReorderMeta | null>(null);
  const suppressHandleClick = useRef(false);
  const [reorder, setReorder] = useState<ReorderView | null>(null);
  const [pickerFor, setPickerFor] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const layoutKey = sections
    .flatMap((section) => [`aisle:${section.id}`, ...section.items.map((i) => `row:${i.id}`)])
    .join(",");

  function focusHandle(id: string) {
    // React moves the row's DOM node, which can drop focus; put it back.
    window.requestAnimationFrame(() => {
      scrollRef.current
        ?.querySelector<HTMLElement>(`[data-reorder-handle="${CSS.escape(id)}"]`)
        ?.focus();
    });
  }

  /** Put `id` right after or before another item in the full list order. */
  function placeItem(id: string, anchor: { after?: string; before?: string }) {
    const without = items.filter((item) => item.id !== id);
    let index = -1;
    if (anchor.after) {
      const at = without.findIndex((item) => item.id === anchor.after);
      if (at >= 0) index = at + 1;
    } else if (anchor.before) {
      index = without.findIndex((item) => item.id === anchor.before);
    }
    if (index >= 0) moveItem(id, index);
  }

  /**
   * Move an item to another aisle (remembered for the household) and say so,
   * with Undo putting back both the aisle and, if it moved, the position.
   */
  function commitAisleChange(item: ShoppingItem, aisle: AisleId, previousIndex?: number) {
    const before = aisleFor(item.name, aisleOverrides, customAisles);
    if (before === aisle) return false;
    setAisle(item.name, aisle);
    offerUndo(`${item.name} now goes in ${labelOf(aisle)}`, () => {
      setAisle(item.name, before);
      if (previousIndex !== undefined) moveItem(item.id, previousIndex);
    });
    return true;
  }

  function changeAisle(item: ShoppingItem, aisle: AisleId) {
    setPickerFor(null);
    commitAisleChange(item, aisle);
    focusHandle(item.id);
  }

  function updateReorder() {
    const meta = reorderMeta.current;
    const scroller = scrollRef.current;
    if (!meta || !scroller) return;
    const dragged = meta.flow[meta.from];
    const first = meta.flow[0];
    const last = meta.flow[meta.flow.length - 1];
    // Keep the row near the list so it can't grow the scroll area; half a row
    // of slack lets its centre pass the last entry's midpoint.
    const slack = dragged.height / 2;
    const dy = Math.min(
      Math.max(
        meta.lastY - meta.startY + (scroller.scrollTop - meta.startScroll),
        first.top - dragged.top - slack,
      ),
      last.top + last.height - (dragged.top + dragged.height) + slack,
    );
    const center = dragged.top + dragged.height / 2 + dy;
    let insertAt = 0;
    meta.flow.forEach((entry, i) => {
      if (i !== meta.from && entry.top + entry.height / 2 < center) insertAt++;
    });
    // Never above the first aisle's header.
    meta.insertAt = Math.max(1, insertAt);
    const offsets: Record<string, number> = {};
    meta.flow.forEach((entry, i) => {
      if (i === meta.from) return;
      const without = i > meta.from ? i - 1 : i;
      if (i > meta.from && without < meta.insertAt) offsets[entry.key] = -dragged.height;
      else if (i < meta.from && without >= meta.insertAt) offsets[entry.key] = dragged.height;
    });
    setReorder({ id: meta.id, dy, offsets });
  }

  function autoScroll() {
    const meta = reorderMeta.current;
    const scroller = scrollRef.current;
    if (!meta || !scroller) return;
    if (meta.moved) {
      const bounds = scroller.getBoundingClientRect();
      const fromTop = meta.lastY - bounds.top;
      const fromBottom = bounds.bottom - meta.lastY;
      // Only scroll the way the finger is heading, so a drag that starts near
      // an edge doesn't lurch the list in the opposite direction.
      let step = 0;
      if (fromTop < AUTOSCROLL_EDGE_PX && meta.lastY < meta.startY) {
        step = -AUTOSCROLL_MAX_PX * (1 - Math.max(0, fromTop) / AUTOSCROLL_EDGE_PX);
      } else if (fromBottom < AUTOSCROLL_EDGE_PX && meta.lastY > meta.startY) {
        step = AUTOSCROLL_MAX_PX * (1 - Math.max(0, fromBottom) / AUTOSCROLL_EDGE_PX);
      }
      if (step) {
        const before = scroller.scrollTop;
        scroller.scrollTop = Math.min(meta.maxScroll, Math.max(0, before + step));
        if (scroller.scrollTop !== before) updateReorder();
      }
    }
    meta.frame = window.requestAnimationFrame(autoScroll);
  }

  function startReorder(id: string, e: React.PointerEvent<HTMLButtonElement>) {
    if (reorderMeta.current || (e.pointerType === "mouse" && e.button !== 0)) return;
    const scroller = scrollRef.current;
    if (!scroller) return;
    const origin = scroller.getBoundingClientRect().top - scroller.scrollTop;
    const flow = Array.from(
      scroller.querySelectorAll<HTMLElement>("[data-flow-key]"),
      (el): FlowEntry => {
        const r = el.getBoundingClientRect();
        const key = el.dataset.flowKey!;
        return {
          key,
          kind: key.startsWith("row:") ? "row" : "header",
          aisle: el.dataset.aisle as AisleId,
          id: key.startsWith("row:") ? key.slice(4) : undefined,
          top: r.top - origin,
          height: r.height,
        };
      },
    );
    const from = flow.findIndex((entry) => entry.id === id);
    if (from < 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    reorderMeta.current = {
      id,
      pointerId: e.pointerId,
      layout: layoutKey,
      flow,
      from,
      insertAt: from,
      moved: false,
      startY: e.clientY,
      lastY: e.clientY,
      startScroll: scroller.scrollTop,
      maxScroll: scroller.scrollHeight - scroller.clientHeight,
      frame: window.requestAnimationFrame(autoScroll),
    };
  }

  function moveReorder(e: React.PointerEvent<HTMLButtonElement>) {
    const meta = reorderMeta.current;
    if (!meta || meta.pointerId !== e.pointerId) return;
    meta.lastY = e.clientY;
    if (!meta.moved) {
      if (Math.abs(meta.lastY - meta.startY) < DRAG_START_PX) return;
      meta.moved = true;
      setPickerFor(null);
    }
    updateReorder();
  }

  function endReorder(e: React.PointerEvent<HTMLButtonElement>, cancelled: boolean) {
    const meta = reorderMeta.current;
    if (!meta || meta.pointerId !== e.pointerId) return;
    window.cancelAnimationFrame(meta.frame);
    reorderMeta.current = null;
    setReorder(null);
    if (!meta.moved) return; // a tap: the click handler opens the aisle picker
    suppressHandleClick.current = true;
    window.setTimeout(() => {
      suppressHandleClick.current = false;
    }, 400);
    // A sync that changed the list mid-drag makes the captured layout stale.
    if (cancelled || meta.layout !== layoutKey || meta.insertAt === meta.from) return;

    const item = items.find((i) => i.id === meta.id);
    if (!item) return;
    const others = meta.flow.filter((_, i) => i !== meta.from);
    const prev = others[meta.insertAt - 1];
    const next = others[meta.insertAt];
    const target = prev.aisle;
    const previousIndex = items.findIndex((i) => i.id === item.id);
    if (prev.kind === "row") placeItem(item.id, { after: prev.id });
    else if (next?.kind === "row" && next.aisle === target) placeItem(item.id, { before: next.id });
    // The toast (a live region) announces aisle changes; plain moves get a quiet note.
    if (!commitAisleChange(item, target, previousIndex)) setAnnouncement(`${item.name} moved`);
  }

  function onHandleClick(id: string) {
    if (suppressHandleClick.current) {
      suppressHandleClick.current = false;
      return;
    }
    setPickerFor((open) => (open === id ? null : id));
  }

  /** Arrow keys move within the item's aisle; Enter/Space opens the aisle picker. */
  function reorderByKey(id: string, e: React.KeyboardEvent<HTMLButtonElement>) {
    const section = sections.find((s) => s.items.some((item) => item.id === id));
    if (!section) return;
    const rows = section.items;
    const index = rows.findIndex((item) => item.id === id);
    let anchor: { after?: string; before?: string } | null = null;
    if (e.key === "ArrowUp" && index > 0) anchor = { before: rows[index - 1].id };
    else if (e.key === "ArrowDown" && index < rows.length - 1) anchor = { after: rows[index + 1].id };
    else if (e.key === "Home" && index > 0) anchor = { before: rows[0].id };
    else if (e.key === "End" && index < rows.length - 1) anchor = { after: rows[rows.length - 1].id };
    else if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    if (!anchor) return;
    placeItem(id, anchor);
    const position = e.key === "Home" ? 1 : e.key === "End" ? rows.length : index + (e.key === "ArrowUp" ? 0 : 2);
    setAnnouncement(`${rows[index].name} moved to position ${position} of ${rows.length} in ${section.label}`);
    focusHandle(id);
  }

  function reorderHandle(item: ShoppingItem, aisle: AisleId): ReorderHandle {
    const key = `row:${item.id}`;
    const active = reorder?.id === item.id;
    return {
      offset: active ? reorder.dy : (reorder?.offsets[key] ?? 0),
      active,
      shifting: reorder !== null,
      aisle,
      aisleLabel: labelOf(aisle),
      aisleChoices,
      pickerOpen: pickerFor === item.id,
      onPointerDown: (e) => startReorder(item.id, e),
      onPointerMove: moveReorder,
      onPointerEnd: endReorder,
      onKeyDown: (e) => reorderByKey(item.id, e),
      onClick: () => onHandleClick(item.id),
      onPick: (next) => changeAisle(item, next),
      onPickerClose: () => {
        setPickerFor(null);
        focusHandle(item.id);
      },
    };
  }

  function headerStyle(aisle: AisleId): React.CSSProperties {
    const offset = reorder?.offsets[`aisle:${aisle}`] ?? 0;
    return {
      transform: offset ? `translateY(${offset}px)` : undefined,
      transition: reorder ? `transform ${REORDER_SHIFT_MS}ms ease` : undefined,
    };
  }

  useEffect(
    () => () => {
      if (reorderMeta.current) window.cancelAnimationFrame(reorderMeta.current.frame);
    },
    [],
  );

  const excludeLower = useMemo(
    () =>
      new Set(items.map((item) => item.name.trim().toLowerCase())),
    [items],
  );

  const suggestions = useMemo(() => {
    if (suggestDismissed) return [];
    return matchShoppingHistory(name, excludeLower);
  }, [name, excludeLower, suggestDismissed]);

  function resetAddForm() {
    setName("");
    setQty("");
    setHighlight(-1);
    setSuggestDismissed(false);
    nameRef.current?.focus({ preventScroll: true });
  }

  function submitAdd() {
    const trimmed = name.trim();
    if (!trimmed) return;
    addItem({ name: trimmed, qty: qty.trim() });
    resetAddForm();
  }

  function acceptSuggestion(entry: ShoppingHistoryEntry) {
    const usedQty = qty.trim() ? qty.trim() : entry.qty;
    addItem({ name: entry.name, qty: usedQty });
    resetAddForm();
  }

  function hideSuggestions() {
    setSuggestDismissed(true);
    setHighlight(-1);
  }

  function handleAddFocus(e: React.FocusEvent<HTMLInputElement>) {
    e.currentTarget.focus({ preventScroll: true });
  }

  function handleNameFocus(e: React.FocusEvent<HTMLInputElement>) {
    handleAddFocus(e);
    window.clearTimeout(blurTimer.current);
    setSuggestDismissed(false);
  }

  function handleNameBlur() {
    window.clearTimeout(blurTimer.current);
    blurTimer.current = window.setTimeout(() => setSuggestDismissed(true), 180);
  }

  function handleNameChange(value: string) {
    setName(value);
    setHighlight(-1);
    if (!value.trim()) setSuggestDismissed(false);
  }

  function handleNameKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") {
      if (suggestions.length === 0) return;
      e.preventDefault();
      e.stopPropagation();
      hideSuggestions();
      return;
    }
    if (e.key === "ArrowDown") {
      if (suggestions.length === 0) return;
      e.preventDefault();
      setHighlight((i) => (i + 1) % suggestions.length);
      return;
    }
    if (e.key === "ArrowUp") {
      if (suggestions.length === 0) return;
      e.preventDefault();
      setHighlight((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
      return;
    }
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (highlight >= 0) {
      const picked = suggestions[highlight];
      if (picked) acceptSuggestion(picked);
      return;
    }
    submitAdd();
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col lg:pt-5">
      <header data-sheet-chrome className="flex items-start justify-between gap-3 px-5 pb-3.5">
        <div className="min-w-0">
          <h2
            id={SHOPPING_LIST_TITLE_ID}
            tabIndex={-1}
            className="text-[1.375rem] font-bold leading-tight tracking-[-0.01em] outline-none"
            style={{ fontFamily: DISPLAY_FONT }}
          >
            Shopping list
          </h2>
        </div>
        {arranging ? (
          <button
            type="button"
            onClick={closeArrange}
            className="-mr-1 mt-0.5 min-h-9 shrink-0 rounded-full bg-[var(--accent)] px-4 text-[0.84rem] font-semibold text-white outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)] lg:hover:bg-[var(--accent-dark)]"
          >
            Done
          </button>
        ) : (
          total > 0 ? (
            <button
              type="button"
              onClick={handleClearAll}
              className="mt-1 shrink-0 whitespace-nowrap rounded-md px-1 py-1 text-[0.78rem] font-medium text-[var(--ink-faint)] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[var(--accent)] lg:hover:text-[var(--danger)]"
            >
              Clear all
            </button>
          ) : null
        )}
      </header>

      {total > 0 && !arranging ? (
        <p data-sheet-chrome className="px-5 pb-3 text-base italic text-[var(--ink-faint)]">
          Tap to tick · swipe to remove ·{" "}
          <GripIcon className="inline-block align-[-0.15em]" /> to move
        </p>
      ) : null}

      <div
        data-sheet-chrome
        hidden={arranging}
        className="flex shrink-0 gap-2 border-y border-[var(--line)] bg-[var(--tint)] px-5 py-3.5"
      >
        <input
          value={qty}
          onChange={(e) => setQty(e.target.value)}
          onFocus={handleAddFocus}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            nameRef.current?.focus({ preventScroll: true });
          }}
          aria-label="Quantity"
          placeholder="Qty"
          maxLength={8}
          autoComplete="off"
          enterKeyHint="next"
          className="w-14 rounded-lg border border-[var(--line)] bg-[var(--card)] px-2 py-2 text-center text-base outline-none placeholder:text-[var(--ink-faint)] focus:border-[var(--accent)] focus:ring-[3px] focus:ring-[var(--accent-soft)] lg:text-sm"
        />
        <input
          ref={nameRef}
          value={name}
          onChange={(e) => handleNameChange(e.target.value)}
          onFocus={handleNameFocus}
          onBlur={handleNameBlur}
          onKeyDown={handleNameKeyDown}
          aria-label="Item name"
          aria-autocomplete="list"
          aria-expanded={suggestions.length > 0}
          aria-controls={SUGGEST_LIST_ID}
          aria-activedescendant={
            highlight >= 0 ? `${SUGGEST_LIST_ID}-${highlight}` : undefined
          }
          placeholder="Add item…"
          maxLength={60}
          autoComplete="off"
          enterKeyHint="done"
          className="min-w-0 flex-1 rounded-lg border border-[var(--line)] bg-[var(--card)] px-2.5 py-2 text-base outline-none placeholder:text-[var(--ink-faint)] focus:border-[var(--accent)] focus:ring-[3px] focus:ring-[var(--accent-soft)] lg:text-sm"
        />
        <button
          type="button"
          disabled={!name.trim()}
          onClick={submitAdd}
          className="shrink-0 rounded-lg bg-[var(--accent)] px-4 text-[0.84rem] font-semibold text-white outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[var(--ink)] disabled:opacity-40 lg:hover:bg-[var(--accent-dark)]"
        >
          Add
        </button>
      </div>

      {suggestions.length > 0 && !arranging ? (
        <div
          data-sheet-chrome
          className="relative shrink-0 border-b border-[var(--line)] bg-[var(--card)]"
        >
          <div className="flex items-center justify-between gap-2 px-3">
            <p className="px-2 text-[0.78rem] font-medium text-[var(--muted)]">
              Suggestions
            </p>
            <button
              type="button"
              aria-label="Hide suggestions"
              onPointerDown={(e) => {
                e.preventDefault();
                hideSuggestions();
              }}
              onClick={hideSuggestions}
              className="grid h-11 w-11 shrink-0 place-items-center rounded-md text-[1.19rem] leading-none text-[var(--ink-faint)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] lg:hover:text-[var(--danger)]"
            >
              ✕
            </button>
          </div>
          <ul id={SUGGEST_LIST_ID} role="listbox" className="px-2 pb-2">
            {suggestions.map((entry, index) => {
              const qtyLabel = formatSuggestQty(entry.qty);
              const selected = highlight === index;
              return (
                <li key={entry.name.toLowerCase()}>
                  <button
                    type="button"
                    id={`${SUGGEST_LIST_ID}-${index}`}
                    role="option"
                    aria-selected={selected}
                    tabIndex={-1}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      acceptSuggestion(entry);
                    }}
                    className={`flex min-h-11 w-full items-center gap-2.5 rounded-[10px] px-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                      selected
                        ? "bg-[var(--accent-soft)]"
                        : "lg:hover:bg-[var(--tint)]"
                    }`}
                  >
                    <span
                      className="min-w-0 flex-1 break-words text-xl leading-snug"
                      style={{ fontFamily: DISPLAY_FONT }}
                    >
                      {entry.name}
                    </span>
                    {qtyLabel ? (
                      <span className="shrink-0 text-right text-[1.03rem] tabular-nums text-[var(--ink-faint)]">
                        {qtyLabel}
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={scrollRef}
          data-sheet-scroll
          onPointerDownCapture={pauseSettle}
          className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pt-2 ${undo ? "pb-20" : "pb-1"}`}
        >
          {arranging ? (
            <AisleOrderEditor
              order={aisleOrder}
              labelOf={labelOf}
              customAisles={customAisles}
              counts={aisleCounts}
              isDefault={isDefaultAisleOrder(aisleOrder, customAisles)}
              candidates={aisleCandidates}
              onChange={setAisleOrder}
              onReset={resetAisleOrder}
              onCreate={createAisle}
              onUpdate={updateCustomAisle}
              onDelete={deleteAisle}
            />
          ) : total === 0 ? (
            <p className="px-5 py-9 text-center text-lg leading-relaxed text-[var(--muted)]">
              No items yet.
              <br />
              Add one above, or from a recipe.
            </p>
          ) : (
            <>
              {toBuy.length > 0 ? (
                sections.map((section, index) => (
                  <section
                    key={section.id}
                    aria-labelledby={`aisle-${section.id}`}
                    className="relative"
                  >
                    <h3
                      id={`aisle-${section.id}`}
                      data-flow-key={`aisle:${section.id}`}
                      data-aisle={section.id}
                      style={headerStyle(section.id)}
                      className={`relative px-2.5 pb-1 text-[0.84rem] font-semibold text-[var(--muted)] ${
                        index === 0 ? "pt-1" : "pt-4"
                      }`}
                    >
                      {section.label}
                    </h3>
                    {index === 0 ? (
                      <button
                        ref={arrangeButtonRef}
                        type="button"
                        onClick={openArrange}
                        className="absolute right-1 top-0 flex min-h-7 items-center gap-1 rounded-md px-1.5 text-[0.78rem] font-semibold text-[var(--accent)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] lg:hover:text-[var(--accent-dark)]"
                      >
                        <SortIcon />
                        Aisle order
                      </button>
                    ) : null}
                    <ul aria-labelledby={`aisle-${section.id}`}>
                      {section.items.map((item) => (
                        <ShoppingRow
                          key={item.id}
                          item={item}
                          onToggle={() => toggleInPlace(item)}
                          onRemove={() => handleRemove(item)}
                          reorder={reorderHandle(item, section.id)}
                        />
                      ))}
                    </ul>
                  </section>
                ))
              ) : (
                <p className="px-2.5 py-3 text-lg italic text-[var(--muted)]">
                  Everything&rsquo;s ticked off.
                </p>
              )}

              {ticked.length > 0 ? (
                <section aria-labelledby={TICKED_TITLE_ID} className="mt-2">
                  <div className="flex items-center justify-between gap-3 border-t border-[var(--line)] pl-2.5 pt-1">
                    <h3
                      id={TICKED_TITLE_ID}
                      className="text-[0.84rem] font-medium text-[var(--muted)]"
                    >
                      Ticked off ({ticked.length})
                    </h3>
                    <button
                      type="button"
                      onClick={handleClearChecked}
                      className="min-h-11 shrink-0 whitespace-nowrap rounded-md px-2 text-[0.84rem] font-semibold text-[var(--accent)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] lg:hover:text-[var(--accent-dark)]"
                    >
                      Clear ticked
                    </button>
                  </div>
                  <ul aria-labelledby={TICKED_TITLE_ID}>
                    {ticked.map((item) => (
                      <ShoppingRow
                        key={item.id}
                        item={item}
                        onToggle={() => toggleInPlace(item)}
                        onRemove={() => handleRemove(item)}
                      />
                    ))}
                  </ul>
                </section>
              ) : null}
            </>
          )}
        </div>

        <p id={REORDER_HINT_ID} hidden>
          Drag, or use the up and down arrow keys, to reorder within the aisle.
          Press Enter to choose a different aisle.
        </p>
        <p aria-live="polite" className="sr-only">
          {announcement}
        </p>

        {/* Always mounted so screen readers announce the message when it appears. */}
        <div
          role="status"
          className="pointer-events-none absolute inset-x-3 bottom-3 z-10"
        >
          {undo ? (
            <UndoToast
              key={undo.key}
              message={undo.message}
              onUndo={handleUndo}
              onExpire={dismissUndo}
            />
          ) : null}
        </div>
      </div>

      <p className="hidden shrink-0 px-5 pb-4 pt-2.5 text-center text-base text-[var(--ink-faint)] lg:block">
        Synced across devices
      </p>
    </div>
  );
}

/**
 * Ticking saves straight away, but the row stays where it is until the list has
 * been left alone for a moment. Moving it at once slid the next row under the
 * finger, so a second tap ticked the wrong item.
 *
 * `held` maps an item id to the section it's still shown in (true = ticked off).
 */
function useHeldRows(setChecked: (id: string, checked: boolean) => void) {
  const [held, setHeld] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const timer = useRef<number>(0);

  const settleSoon = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setHeld((prev) => (prev.size ? new Map() : prev));
    }, SETTLE_MS);
  }, []);

  /** Never move rows mid-press; the countdown restarts on release. */
  const pauseSettle = useCallback(() => window.clearTimeout(timer.current), []);

  useEffect(() => {
    window.addEventListener("pointerup", settleSoon);
    window.addEventListener("pointercancel", settleSoon);
    return () => {
      window.removeEventListener("pointerup", settleSoon);
      window.removeEventListener("pointercancel", settleSoon);
      window.clearTimeout(timer.current);
    };
  }, [settleSoon]);

  function toggleInPlace(item: ShoppingItem) {
    setHeld((prev) =>
      prev.has(item.id) ? prev : new Map(prev).set(item.id, item.checked),
    );
    setChecked(item.id, !item.checked);
    settleSoon();
  }

  return { held, toggleInPlace, pauseSettle };
}

function UndoToast({
  message,
  onUndo,
  onExpire,
}: {
  message: string;
  onUndo: () => void;
  onExpire: () => void;
}) {
  // Pause while the pointer or focus is on it so there's time to react.
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(onExpire, UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [paused, onExpire]);

  return (
    <div
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="pointer-events-auto flex items-center gap-3 rounded-xl bg-[var(--ink)] py-1 pl-4 pr-1 text-white shadow-lg"
    >
      <p className="min-w-0 flex-1 truncate text-[0.95rem]">{message}</p>
      <button
        type="button"
        onClick={onUndo}
        className="min-h-11 shrink-0 rounded-lg px-3.5 text-[0.95rem] font-semibold text-[var(--accent-soft)] outline-none focus-visible:ring-2 focus-visible:ring-white"
      >
        Undo
      </button>
    </div>
  );
}

function AislePicker({
  id,
  itemName,
  current,
  choices,
  onPick,
  onClose,
}: {
  id: string;
  itemName: string;
  current: AisleId;
  choices: { id: AisleId; label: string }[];
  onPick: (aisle: AisleId) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  // Opening near the bottom of the list would leave the choices out of view.
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);

  return (
    <div
      ref={ref}
      id={id}
      data-aisle-picker
      role="group"
      aria-label={`Aisle for ${itemName}`}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        // Keep the sheet open; just close the picker.
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
      className="relative flex flex-wrap gap-1.5 bg-[var(--card)] px-2.5 pb-3 pt-1"
    >
      {choices.map((aisle) => {
        const selected = aisle.id === current;
        return (
          <button
            key={aisle.id}
            type="button"
            aria-pressed={selected}
            onClick={() => onPick(aisle.id)}
            className={`min-h-10 rounded-full border px-3.5 text-[0.84rem] font-medium outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
              selected
                ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                : "border-[var(--line)] bg-[var(--card)] text-[var(--ink)] lg:hover:bg-[var(--tint)]"
            }`}
          >
            {aisle.label}
          </button>
        );
      })}
    </div>
  );
}

function SortIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      width="15"
      height="15"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M7 20V4M3.5 7.5 7 4l3.5 3.5M17 4v16M13.5 16.5 17 20l3.5-3.5" />
    </svg>
  );
}

function GripIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="currentColor"
      className={className}
    >
      <circle cx="9" cy="6" r="1.6" />
      <circle cx="15" cy="6" r="1.6" />
      <circle cx="9" cy="12" r="1.6" />
      <circle cx="15" cy="12" r="1.6" />
      <circle cx="9" cy="18" r="1.6" />
      <circle cx="15" cy="18" r="1.6" />
    </svg>
  );
}

function formatSuggestQty(qty: string): string {
  const trimmed = qty.trim();
  if (!trimmed) return "";
  return /^\d+(\.\d+)?$/.test(trimmed) ? `${trimmed}×` : trimmed;
}

const SWIPE_LOCK_PX = 8;
const SWIPE_REMOVE_PX = 110;
const EXIT_MS = 180;
const COLLAPSE_MS = 160;

type SwipeState = {
  /** Touch identifier for touch input, pointerId for mouse/pen. */
  id: number;
  startX: number;
  startY: number;
  locked: "x" | "y" | null;
};

function ShoppingRow({
  item,
  onToggle,
  onRemove,
  reorder,
}: {
  item: ShoppingItem;
  onToggle: () => void;
  onRemove: () => void;
  /** Present on to-buy rows: shows the drag handle. */
  reorder?: ReorderHandle;
}) {
  const qty = item.qty.trim();
  const qtyLabel = qty ? (/^\d+(\.\d+)?$/.test(qty) ? `${qty}×` : qty) : "";
  const swipe = useRef<SwipeState | null>(null);
  const rowRef = useRef<HTMLLIElement>(null);
  const dxRef = useRef(0);
  const exitingRef = useRef(false);
  // A swipe ends with mouseup/touchend over the row; don't let it count as a tap.
  const suppressClick = useRef(false);
  const lastToggle = useRef(-Infinity);
  const onRemoveRef = useRef(onRemove);
  onRemoveRef.current = onRemove;
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [height, setHeight] = useState<number | null>(null);

  const armed = dx >= SWIPE_REMOVE_PX;

  function updateDx(value: number) {
    dxRef.current = value;
    setDx(value);
  }

  function commitRemove() {
    if (exitingRef.current) return;
    exitingRef.current = true;
    const row = rowRef.current;
    setHeight(row?.offsetHeight ?? null);
    updateDx(row?.offsetWidth ?? 400);
    window.setTimeout(() => setHeight(0), EXIT_MS);
    window.setTimeout(() => onRemoveRef.current(), EXIT_MS + COLLAPSE_MS);
  }

  // Gesture logic shared by touch and mouse/pen input. Only refs and state
  // setters are touched, so the native listeners below can call these safely.
  function beginSwipe(id: number, x: number, y: number) {
    if (exitingRef.current) return;
    suppressClick.current = false;
    swipe.current = { id, startX: x, startY: y, locked: null };
  }

  /** Returns true once the gesture is ours (horizontal), so callers block scrolling. */
  function moveSwipe(id: number, x: number, y: number): boolean {
    const state = swipe.current;
    if (!state || state.id !== id || state.locked === "y") return false;
    const moveX = x - state.startX;
    const moveY = y - state.startY;
    if (!state.locked) {
      if (Math.max(Math.abs(moveX), Math.abs(moveY)) < SWIPE_LOCK_PX) return false;
      // Same rule as the sheet's pull-to-dismiss, so exactly one of them wins.
      if (Math.abs(moveY) > Math.abs(moveX)) {
        state.locked = "y";
        return false;
      }
      state.locked = "x";
      suppressClick.current = true;
      setDragging(true);
    }
    updateDx(Math.max(0, moveX));
    return true;
  }

  function endSwipe(id: number, cancelled: boolean) {
    const state = swipe.current;
    if (!state || state.id !== id) return;
    swipe.current = null;
    setDragging(false);
    if (state.locked === "x") {
      window.setTimeout(() => {
        suppressClick.current = false;
      }, 400);
    }
    if (!cancelled && state.locked === "x" && dxRef.current >= SWIPE_REMOVE_PX) {
      commitRemove();
      return;
    }
    if (dxRef.current !== 0) updateDx(0);
  }

  const gesture = useRef({ beginSwipe, moveSwipe, endSwipe });
  gesture.current = { beginSwipe, moveSwipe, endSwipe };

  // Touch goes through native listeners: React's are passive, and only a
  // non-passive touchmove can stop the list scrolling once we've locked to a
  // horizontal swipe. Pointer events can't: the browser cancels them as soon
  // as it decides to pan, which made diagonal swipes scroll instead.
  useEffect(() => {
    const el = rowRef.current;
    if (!el) return;

    const findTouch = (list: TouchList, id: number) => {
      for (let i = 0; i < list.length; i++) {
        if (list[i].identifier === id) return list[i];
      }
      return undefined;
    };

    const onTouchStart = (e: TouchEvent) => {
      // The drag handle reorders; it never starts a swipe.
      if ((e.target as Element).closest("[data-reorder-handle], [data-aisle-picker]")) return;
      const active = swipe.current;
      if (active) {
        // A second finger means pinch/scroll, not a swipe.
        gesture.current.endSwipe(active.id, true);
        return;
      }
      if (e.touches.length !== 1) return;
      const t = e.changedTouches[0];
      gesture.current.beginSwipe(t.identifier, t.clientX, t.clientY);
    };

    const onTouchMove = (e: TouchEvent) => {
      const state = swipe.current;
      if (!state) return;
      const t = findTouch(e.changedTouches, state.id);
      if (!t) return;
      const ours = gesture.current.moveSwipe(state.id, t.clientX, t.clientY);
      if (ours && e.cancelable) e.preventDefault();
    };

    const onTouchEnd = (e: TouchEvent, cancelled: boolean) => {
      const state = swipe.current;
      if (!state || !findTouch(e.changedTouches, state.id)) return;
      gesture.current.endSwipe(state.id, cancelled);
    };
    const onEnd = (e: TouchEvent) => onTouchEnd(e, false);
    const onCancel = (e: TouchEvent) => onTouchEnd(e, true);

    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onCancel);
    return () => {
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onCancel);
    };
  }, []);

  // Mouse/pen only; touch is handled above.
  function onPointerDown(e: React.PointerEvent<HTMLLIElement>) {
    if (e.pointerType === "touch") return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if ((e.target as Element).closest("[data-reorder-handle], [data-aisle-picker]")) return;
    beginSwipe(e.pointerId, e.clientX, e.clientY);
  }

  function onPointerMove(e: React.PointerEvent<HTMLLIElement>) {
    if (e.pointerType === "touch") return;
    const wasLocked = swipe.current?.locked === "x";
    if (moveSwipe(e.pointerId, e.clientX, e.clientY) && !wasLocked) {
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  }

  function onClick(e: React.MouseEvent) {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    if (exitingRef.current) return;
    // detail is 0 for keyboard and assistive-tech clicks, which don't bounce.
    if (e.detail > 0 && e.timeStamp - lastToggle.current < REPEAT_TAP_MS) return;
    lastToggle.current = e.timeStamp;
    onToggle();
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLButtonElement>) {
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      commitRemove();
    }
  }

  return (
    <li
      ref={rowRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => {
        if (e.pointerType !== "touch") endSwipe(e.pointerId, false);
      }}
      onPointerCancel={(e) => {
        if (e.pointerType !== "touch") endSwipe(e.pointerId, true);
      }}
      data-flow-key={reorder ? `row:${item.id}` : undefined}
      data-aisle={reorder?.aisle}
      style={{
        height: height ?? undefined,
        transform: reorder?.offset ? `translateY(${reorder.offset}px)` : undefined,
        // Neighbours glide aside while dragging; nothing animates on drop, when
        // the offsets clear in the same render as the new order.
        transition:
          reorder?.shifting && !reorder.active
            ? `height ${COLLAPSE_MS}ms ease-in-out, transform ${REORDER_SHIFT_MS}ms ease`
            : `height ${COLLAPSE_MS}ms ease-in-out`,
      }}
      className={`relative touch-pan-y select-none overflow-hidden rounded-[10px] ${
        reorder?.active ? "z-10 shadow-lg" : ""
      }`}
    >
      <div
        aria-hidden
        className="absolute inset-0 flex items-center bg-[var(--danger)] pl-5 text-white"
        style={{ visibility: dx > 0 ? "visible" : "hidden" }}
      >
        <svg
          viewBox="0 0 24 24"
          width="24"
          height="24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{
            opacity: Math.min(1, dx / 48),
            transform: `scale(${armed ? 1.2 : 0.85})`,
            transition: "transform 120ms ease",
          }}
        >
          <path d="M3 6h18" />
          <path d="M8 6V4h8v2" />
          <path d="M6 6l1 14h10l1-14" />
          <path d="M10 10v6M14 10v6" />
        </svg>
      </div>

      <div
        className={`relative flex items-stretch rounded-[10px] ${
          reorder?.active ? "bg-[var(--tint)]" : "bg-[var(--card)] lg:hover:bg-[var(--tint)]"
        }`}
        style={{
          transform: dx ? `translateX(${dx}px)` : undefined,
          transition: dragging
            ? "none"
            : `transform ${EXIT_MS}ms ease-out`,
        }}
      >
      <button
        type="button"
        role="checkbox"
        aria-checked={item.checked}
        aria-keyshortcuts="Delete"
        data-sheet-drag
        data-shopping-row
        onClick={onClick}
        onKeyDown={onKeyDown}
        className={`flex min-w-0 flex-1 items-center gap-3 rounded-[10px] py-3 pl-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)] active:bg-[var(--tint)] ${
          reorder ? "pr-1" : "pr-2.5"
        }`}
      >
        <span
          aria-hidden
          className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 transition-colors ${
            item.checked
              ? "border-[var(--accent)] bg-[var(--accent)] text-white"
              : "border-[var(--muted)]"
          }`}
        >
          {item.checked ? (
            <svg
              viewBox="0 0 24 24"
              width="14"
              height="14"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          ) : null}
        </span>

        <span
          className={`min-w-0 flex-1 break-words text-xl leading-snug ${
            item.checked ? "text-[var(--muted)] line-through" : ""
          }`}
          style={{ fontFamily: DISPLAY_FONT }}
        >
          {item.name}
        </span>

        {qtyLabel ? (
          <span
            className={`shrink-0 text-right text-[1.03rem] tabular-nums ${
              item.checked ? "text-[var(--muted)] line-through" : "text-[var(--ink-faint)]"
            }`}
          >
            {qtyLabel}
          </span>
        ) : null}
      </button>

      {reorder ? (
        <button
          type="button"
          data-reorder-handle={item.id}
          aria-label={`Move ${item.name}, in ${reorder.aisleLabel}`}
          aria-describedby={REORDER_HINT_ID}
          aria-keyshortcuts="ArrowUp ArrowDown Enter"
          aria-expanded={reorder.pickerOpen}
          aria-controls={reorder.pickerOpen ? `aisle-picker-${item.id}` : undefined}
          onClick={reorder.onClick}
          onPointerDown={reorder.onPointerDown}
          onPointerMove={reorder.onPointerMove}
          onPointerUp={(e) => reorder.onPointerEnd(e, false)}
          onPointerCancel={(e) => reorder.onPointerEnd(e, true)}
          onLostPointerCapture={(e) => reorder.onPointerEnd(e, true)}
          onKeyDown={reorder.onKeyDown}
          className={`grid w-11 shrink-0 place-items-center rounded-[10px] text-[var(--muted)] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)] ${
            reorder.active ? "cursor-grabbing" : "cursor-grab"
          }`}
        >
          <GripIcon />
        </button>
      ) : null}
      </div>

      {reorder?.pickerOpen ? (
        <AislePicker
          id={`aisle-picker-${item.id}`}
          itemName={item.name}
          current={reorder.aisle}
          choices={reorder.aisleChoices}
          onPick={reorder.onPick}
          onClose={reorder.onPickerClose}
        />
      ) : null}
    </li>
  );
}
