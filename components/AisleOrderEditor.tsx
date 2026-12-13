"use client";

import { useEffect, useRef, useState } from "react";
import {
  MAX_CUSTOM_AISLES,
  type AisleId,
  type CustomAisle,
  type CustomAisleId,
} from "@/lib/aisles";
import { AisleForm, type AisleCandidate } from "./AisleForm";

const AUTOSCROLL_EDGE_PX = 56;
const AUTOSCROLL_MAX_PX = 14;
/** How far the finger must travel toward an edge before auto-scroll kicks in. */
const AUTOSCROLL_ARM_PX = 8;

type DragMeta = {
  pointerId: number;
  id: AisleId;
  from: number;
  startClientY: number;
  startListTop: number;
  lastClientY: number;
  /** Row boxes relative to the list, measured when the drag starts. */
  rows: { top: number; height: number }[];
  scroller: HTMLElement | null;
  /** Scroll limit when the drag began; the moving row mustn't stretch it. */
  maxScroll: number;
  frame: number;
  to: number;
};

type DragView = { id: AisleId; from: number; to: number; dy: number; height: number };

/**
 * Arrange the household's walk order through the shop, and add, edit or
 * delete the household's own aisles. Rows drag by the grip; the arrow buttons do the same
 * job for keyboard, switch and one-tap users.
 */
export function AisleOrderEditor({
  order,
  labelOf,
  customAisles,
  counts,
  isDefault,
  candidates,
  onChange,
  onReset,
  onCreate,
  onUpdate,
  onDelete,
}: {
  order: AisleId[];
  labelOf: (id: AisleId) => string;
  /** Household aisles, which can be edited and deleted. */
  customAisles: readonly CustomAisle[];
  /** Items on the list per aisle, shown so it's clear which aisles matter today. */
  counts: Partial<Record<AisleId, number>>;
  isDefault: boolean;
  /** Items the aisle form offers to move. */
  candidates: AisleCandidate[];
  onChange: (order: AisleId[]) => void;
  onReset: () => void;
  /** Returns the new aisle's id, or null if it couldn't be added. */
  onCreate: (label: string, keywords: string[], names: string[]) => AisleId | null;
  onUpdate: (aisle: CustomAisle, names: string[]) => void;
  onDelete: (id: CustomAisleId) => void;
}) {
  const listRef = useRef<HTMLOListElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const meta = useRef<DragMeta | null>(null);
  const [drag, setDrag] = useState<DragView | null>(null);
  const [announcement, setAnnouncement] = useState("");
  /** Which form is open: a new aisle, or the id of the aisle being edited. */
  const [formFor, setFormFor] = useState<"new" | CustomAisleId | null>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const canAdd = customAisles.length < MAX_CUSTOM_AISLES;
  const editing = customAisles.find((a) => a.id === formFor);

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
    return () => {
      if (meta.current) cancelAnimationFrame(meta.current.frame);
    };
  }, []);

  function moveTo(id: AisleId, to: number) {
    const from = order.indexOf(id);
    if (from < 0 || to === from || to < 0 || to >= order.length) return;
    const next = order.filter((a) => a !== id);
    next.splice(to, 0, id);
    onChange(next);
    setAnnouncement(`${labelOf(id)}, position ${to + 1} of ${order.length}`);
  }

  function step(id: AisleId, delta: -1 | 1) {
    moveTo(id, order.indexOf(id) + delta);
    // React moves the row's node, which drops focus; keep it on the row, and
    // switch buttons once the row reaches an end and this one is disabled.
    requestAnimationFrame(() => {
      const list = listRef.current;
      if (!list) return;
      const same = list.querySelector<HTMLButtonElement>(
        `[data-aisle-move="${id}:${delta < 0 ? "up" : "down"}"]`,
      );
      const other = list.querySelector<HTMLButtonElement>(
        `[data-aisle-move="${id}:${delta < 0 ? "down" : "up"}"]`,
      );
      (same && !same.disabled ? same : other)?.focus();
    });
  }

  // ---- Drag by the grip ---------------------------------------------------

  function update() {
    const m = meta.current;
    const list = listRef.current;
    if (!m || !list) return;
    const listTop = list.getBoundingClientRect().top;
    // Measured against the list so scrolling mid-drag keeps the row under the finger.
    const dragged = m.rows[m.from];
    const last = m.rows[m.rows.length - 1];
    // Kept near the list so the row can't drift off or grow the scroll area;
    // half a row of slack lets its centre pass the end rows' midpoints.
    const slack = dragged.height / 2;
    const dy = Math.min(
      Math.max(
        m.lastClientY - listTop - (m.startClientY - m.startListTop),
        -dragged.top - slack,
      ),
      last.top + last.height - (dragged.top + dragged.height) + slack,
    );
    const centre = dragged.top + dragged.height / 2 + dy;
    let to = 0;
    m.rows.forEach((row, i) => {
      if (i !== m.from && row.top + row.height / 2 < centre) to++;
    });
    m.to = to;
    setDrag({ id: m.id, from: m.from, to, dy, height: dragged.height });
  }

  function autoScroll() {
    const m = meta.current;
    if (!m) return;
    m.frame = requestAnimationFrame(autoScroll);
    const scroller = m.scroller;
    if (!scroller) return;
    const box = scroller.getBoundingClientRect();
    const y = m.lastClientY;
    let speed = 0;
    if (y < box.top + AUTOSCROLL_EDGE_PX && y < m.startClientY - AUTOSCROLL_ARM_PX) {
      speed = -Math.min(1, (box.top + AUTOSCROLL_EDGE_PX - y) / AUTOSCROLL_EDGE_PX);
    } else if (
      y > box.bottom - AUTOSCROLL_EDGE_PX &&
      y > m.startClientY + AUTOSCROLL_ARM_PX
    ) {
      speed = Math.min(1, (y - (box.bottom - AUTOSCROLL_EDGE_PX)) / AUTOSCROLL_EDGE_PX);
    }
    if (!speed) return;
    const before = scroller.scrollTop;
    scroller.scrollTop = Math.min(m.maxScroll, Math.max(0, before + speed * AUTOSCROLL_MAX_PX));
    if (scroller.scrollTop !== before) update();
  }

  function onGripDown(id: AisleId, e: React.PointerEvent<HTMLButtonElement>) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const list = listRef.current;
    if (!list || meta.current) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Pointer already gone.
    }
    const listTop = list.getBoundingClientRect().top;
    const rows = Array.from(list.children).map((child) => {
      const box = child.getBoundingClientRect();
      return { top: box.top - listTop, height: box.height };
    });
    const scroller = list.closest<HTMLElement>("[data-sheet-scroll]");
    meta.current = {
      pointerId: e.pointerId,
      id,
      from: order.indexOf(id),
      startClientY: e.clientY,
      startListTop: listTop,
      lastClientY: e.clientY,
      rows,
      scroller,
      maxScroll: scroller ? scroller.scrollHeight - scroller.clientHeight : 0,
      frame: 0,
      to: order.indexOf(id),
    };
    meta.current.frame = requestAnimationFrame(autoScroll);
    update();
  }

  function onGripMove(e: React.PointerEvent<HTMLButtonElement>) {
    const m = meta.current;
    if (!m || e.pointerId !== m.pointerId) return;
    m.lastClientY = e.clientY;
    update();
  }

  function onGripEnd(e: React.PointerEvent<HTMLButtonElement>, cancelled: boolean) {
    const m = meta.current;
    if (!m || e.pointerId !== m.pointerId) return;
    cancelAnimationFrame(m.frame);
    meta.current = null;
    const to = m.to;
    // Same render as the new order, so rows land without animating back.
    setDrag(null);
    if (!cancelled) moveTo(m.id, to);
  }

  function rowOffset(index: number): number {
    if (!drag) return 0;
    if (index === drag.from) return drag.dy;
    if (drag.from < drag.to && index > drag.from && index <= drag.to) return -drag.height;
    if (drag.to < drag.from && index >= drag.to && index < drag.from) return drag.height;
    return 0;
  }

  /** Show the aisle's row and put focus on it. */
  function focusRow(id: AisleId, selector: string) {
    requestAnimationFrame(() => {
      const row = listRef.current?.querySelector<HTMLElement>(`[data-aisle-order-row="${id}"]`);
      row?.scrollIntoView({ block: "nearest" });
      row?.querySelector<HTMLButtonElement>(selector)?.focus({ preventScroll: true });
    });
  }

  function submitForm(label: string, keywords: string[], names: string[]) {
    if (editing) {
      onUpdate({ ...editing, label, keywords }, names);
      setFormFor(null);
      setAnnouncement(`Saved ${label}`);
      focusRow(editing.id, "[data-aisle-edit]");
      return;
    }
    const id = onCreate(label, keywords, names);
    setFormFor(null);
    // Ready to be moved into place.
    if (id) focusRow(id, "[data-aisle-move]:not(:disabled)");
  }

  function closeForm() {
    const was = formFor;
    setFormFor(null);
    if (was && was !== "new") focusRow(was, "[data-aisle-edit]");
    else requestAnimationFrame(() => addButtonRef.current?.focus());
  }

  function remove(id: CustomAisleId) {
    setFormFor(null);
    onDelete(id);
    requestAnimationFrame(() => headingRef.current?.focus({ preventScroll: true }));
  }

  return (
    <div className="px-2.5 pb-3">
      <h3
        ref={headingRef}
        tabIndex={-1}
        className="pt-1 text-[1.03rem] font-semibold outline-none"
      >
        Aisle order
      </h3>
      <p className="pb-3 text-base text-[var(--muted)]">
        Put the aisles in the order you walk round the shop. Your list follows it.
      </p>

      <ol ref={listRef} aria-label="Aisles, in walk order" className="relative">
        {order.map((id, index) => {
          const label = labelOf(id);
          const custom = customAisles.some((a) => a.id === id);
          const count = counts[id] ?? 0;
          const dragging = drag?.id === id;
          return (
            <li
              key={id}
              data-aisle-order-row={id}
              style={{
                transform: `translateY(${rowOffset(index)}px)`,
                transition: drag && !dragging ? "transform 150ms ease" : "none",
                zIndex: dragging ? 1 : undefined,
              }}
              className={`relative flex min-h-12 items-center gap-1 border-b border-[var(--line)] bg-[var(--card)] ${
                dragging ? "rounded-lg shadow-[0_6px_18px_rgba(0,0,0,0.14)]" : ""
              }`}
            >
              {/* Pointer-only: the arrow buttons are the accessible way to move. */}
              <button
                type="button"
                tabIndex={-1}
                aria-hidden="true"
                data-aisle-order-handle
                onPointerDown={(e) => onGripDown(id, e)}
                onPointerMove={onGripMove}
                onPointerUp={(e) => onGripEnd(e, false)}
                onPointerCancel={(e) => onGripEnd(e, true)}
                className="grid h-11 w-10 shrink-0 cursor-grab place-items-center text-[var(--ink-faint)] active:cursor-grabbing"
              >
                <GripIcon />
              </button>
              <span className="min-w-0 flex-1 text-lg leading-snug">
                {label}
                {count > 0 ? (
                  <span className="block text-[0.84rem] leading-tight text-[var(--ink-faint)]">
                    {count} on list
                  </span>
                ) : null}
              </span>
              {custom ? (
                <button
                  type="button"
                  data-aisle-edit
                  aria-label={`Edit ${label} aisle`}
                  aria-expanded={formFor === id}
                  onClick={() => setFormFor(formFor === id ? null : (id as CustomAisleId))}
                  className="grid h-11 w-9 shrink-0 place-items-center rounded-md text-[var(--muted)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] lg:hover:text-[var(--ink)]"
                >
                  <PencilIcon />
                </button>
              ) : null}
              <ArrowButton
                id={id}
                dir="up"
                label={`Move ${label} up`}
                disabled={index === 0}
                onClick={() => step(id, -1)}
              />
              <ArrowButton
                id={id}
                dir="down"
                label={`Move ${label} down`}
                disabled={index === order.length - 1}
                onClick={() => step(id, 1)}
              />
            </li>
          );
        })}
      </ol>

      {formFor === "new" || editing ? (
        <div className="pt-3">
          <AisleForm
            key={formFor}
            editing={editing}
            candidates={candidates}
            existingLabels={order.map(labelOf)}
            onSubmit={submitForm}
            onCancel={closeForm}
            onDelete={editing ? () => remove(editing.id) : undefined}
          />
        </div>
      ) : (
        <button
          ref={addButtonRef}
          type="button"
          onClick={() => setFormFor("new")}
          disabled={!canAdd}
          className="mt-2 flex min-h-11 w-full items-center gap-2 rounded-lg border border-dashed border-[var(--line)] px-3 text-left text-base font-semibold text-[var(--accent)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:text-[var(--ink-faint)] lg:hover:bg-[var(--tint)]"
        >
          <span aria-hidden className="text-xl leading-none">+</span>
          {canAdd ? "New aisle" : `New aisle (limit of ${MAX_CUSTOM_AISLES} reached)`}
        </button>
      )}

      <button
        type="button"
        onClick={onReset}
        disabled={isDefault}
        className="mt-1 min-h-11 rounded-md px-1 text-[0.84rem] font-semibold text-[var(--accent)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:text-[var(--ink-faint)] disabled:opacity-60 lg:hover:text-[var(--accent-dark)]"
      >
        Reset to default order
      </button>

      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}

function ArrowButton({
  id,
  dir,
  label,
  disabled,
  onClick,
}: {
  id: AisleId;
  dir: "up" | "down";
  label: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-aisle-move={`${id}:${dir}`}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="grid h-11 w-11 shrink-0 place-items-center rounded-md text-[var(--muted)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:opacity-25 lg:hover:bg-[var(--tint)]"
    >
      <svg
        aria-hidden
        viewBox="0 0 24 24"
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={dir === "down" ? { transform: "rotate(180deg)" } : undefined}
      >
        <path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" />
      </svg>
    </button>
  );
}

function PencilIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4zM13.5 6.5l4 4" />
    </svg>
  );
}

function GripIcon() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
      <circle cx="9" cy="6" r="1.6" />
      <circle cx="15" cy="6" r="1.6" />
      <circle cx="9" cy="12" r="1.6" />
      <circle cx="15" cy="12" r="1.6" />
      <circle cx="9" cy="18" r="1.6" />
      <circle cx="15" cy="18" r="1.6" />
    </svg>
  );
}
