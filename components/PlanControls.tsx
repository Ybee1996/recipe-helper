"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { parsePence } from "@/lib/price-checks";
import { recipePhoto } from "@/lib/recipe-photo";
import { useSheetDismiss } from "@/lib/sheet-dismiss";
import type { Recipe } from "@/lib/types";

export const DISPLAY_FONT = "var(--font-display), Georgia, serif";
export const FOCUS =
  "outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--paper)]";
export const CARD = "rounded-3xl border border-[var(--line)] bg-[var(--card)]";
export const MAIN_BUTTON = `flex min-h-13 w-full items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-6 text-base font-semibold text-white disabled:opacity-50 ${FOCUS}`;
export const QUIET_BUTTON = `inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[var(--chip)] px-4 text-sm font-semibold text-[var(--ink)] disabled:opacity-50 ${FOCUS}`;

export const pounds = (pence: number) => `£${(pence / 100).toFixed(2)}`;
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const PATHS = {
  back: "M10 3.5 5.5 8l4.5 4.5",
  close: "m4 4 8 8m0-8-8 8",
  minus: "M3.5 8h9",
  plus: "M8 3.5v9M3.5 8h9",
  tick: "m3.5 8.5 3 3 6-7",
  swap: "M3 6h9.5L10 3.5M13 10H3.5L6 12.5",
  lock: "M4 7.5h8v5.5H4zM5.5 7.5V5.3a2.5 2.5 0 0 1 5 0v2.2",
  unlock: "M4 7.5h8v5.5H4zM5.5 7.5V5.3a2.5 2.5 0 0 1 4.8-.9",
  more: "M3.5 8h.01M8 8h.01M12.5 8h.01",
};

export function Icon({ name, size = 20 }: { name: keyof typeof PATHS; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true" className="shrink-0">
      <path
        d={PATHS[name]}
        stroke="currentColor"
        strokeWidth={name === "more" ? 2.2 : 1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Stepper({
  label,
  hint,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  onChange: (next: number) => void;
}) {
  const id = useId();
  const button = (by: 1 | -1) => (
    <button
      type="button"
      aria-label={by > 0 ? `More: ${label}` : `Fewer: ${label}`}
      disabled={by > 0 ? value >= max : value <= min}
      onClick={() => onChange(value + by)}
      className={`grid size-12 place-items-center rounded-full bg-[var(--chip)] disabled:opacity-35 ${FOCUS}`}
    >
      <Icon name={by > 0 ? "plus" : "minus"} />
    </button>
  );
  return (
    <div role="group" aria-labelledby={id} className="flex items-center justify-between gap-3 p-4">
      <div className="min-w-0">
        <p id={id} className="font-semibold">
          {label}
        </p>
        {hint ? <p className="text-sm text-[var(--muted)]">{hint}</p> : null}
      </div>
      <div className="flex shrink-0 items-center">
        {button(-1)}
        <output aria-live="polite" className="w-10 text-center text-xl font-semibold tabular-nums">
          {value}
        </output>
        {button(1)}
      </div>
    </div>
  );
}

const CHOICE =
  "inline-flex min-h-12 cursor-pointer items-center justify-center gap-1.5 px-4 text-sm font-semibold transition-[border-radius,background-color] duration-200 has-focus-visible:ring-2 has-focus-visible:ring-[var(--accent)] has-focus-visible:ring-offset-2 motion-reduce:transition-none";
const CHOICE_ON = "rounded-full bg-[var(--ink)] text-[var(--paper)]";

/** Pick any number, or none. */
export function Chips<T extends string>({
  legend,
  hint,
  options,
  chosen,
  onChange,
}: {
  legend: string;
  hint?: string;
  options: readonly { id: T; label: string }[];
  chosen: readonly T[];
  onChange: (next: T[]) => void;
}) {
  return (
    <fieldset>
      <legend className="font-semibold">{legend}</legend>
      {hint ? <p className="text-sm text-[var(--muted)]">{hint}</p> : null}
      <div className="mt-2.5 flex flex-wrap gap-2">
        {options.map(({ id, label }) => {
          const on = chosen.includes(id);
          return (
            <label key={id} className={`${CHOICE} ${on ? CHOICE_ON : "rounded-2xl bg-[var(--chip)]"}`}>
              <input
                type="checkbox"
                className="sr-only"
                checked={on}
                onChange={() => onChange(on ? chosen.filter((other) => other !== id) : [...chosen, id])}
              />
              {on ? <Icon name="tick" size={16} /> : null}
              {label}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Pick exactly one: a row of joined buttons. */
export function OneOf<T extends string | number>({
  legend,
  options,
  chosen,
  onChange,
}: {
  legend: string;
  options: readonly { id: T; label: string }[];
  chosen: T;
  onChange: (next: T) => void;
}) {
  const name = useId();
  return (
    <fieldset>
      <legend className="font-semibold">{legend}</legend>
      <div className="mt-2.5 flex gap-0.5">
        {options.map(({ id, label }) => (
          <label
            key={id}
            className={`${CHOICE} flex-1 px-1! ${
              id === chosen
                ? CHOICE_ON
                : "rounded-lg bg-[var(--chip)] first-of-type:rounded-l-3xl last-of-type:rounded-r-3xl"
            }`}
          >
            <input
              type="radio"
              name={name}
              className="sr-only"
              checked={id === chosen}
              onChange={() => onChange(id)}
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** A price in pounds. Reports pence, or null while it can't be read. */
export function MoneyInput({
  pence,
  onChange,
  label,
  invalid,
  className = "",
  ...rest
}: {
  pence: number;
  onChange: (pence: number | null) => void;
  label: string;
  invalid?: boolean;
  className?: string;
  id?: string;
  disabled?: boolean;
  enterKeyHint?: "next" | "done";
  "aria-describedby"?: string;
}) {
  const shown = pence % 100 ? (pence / 100).toFixed(2) : String(pence / 100);
  // What is being typed, until the field is left.
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <span
      className={`inline-flex min-h-12 items-center rounded-2xl border bg-[var(--card)] px-3 focus-within:ring-2 focus-within:ring-[var(--accent)] ${
        invalid ? "border-[var(--danger)]" : "border-[var(--ink-faint)]"
      } ${rest.disabled ? "opacity-40" : ""} ${className}`}
    >
      <span aria-hidden="true" className="text-[var(--muted)]">
        £
      </span>
      <input
        {...rest}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        aria-label={label}
        aria-invalid={invalid || undefined}
        value={draft ?? shown}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          setDraft(e.target.value);
          onChange(parsePence(e.target.value));
        }}
        onBlur={() => {
          if (draft !== null && parsePence(draft) !== null) setDraft(null);
        }}
        className="w-full min-w-0 bg-transparent pl-0.5 text-base font-semibold tabular-nums outline-none"
      />
    </span>
  );
}

export function Thumb({ recipe, className }: { recipe: Recipe; className: string }) {
  const photo = recipePhoto(recipe, "thumb");
  return (
    <span className={`block shrink-0 overflow-hidden bg-[var(--chip)] ${className}`}>
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={photo.src}
          alt=""
          loading="lazy"
          className="size-full object-cover"
          style={{ objectPosition: photo.objectPosition }}
        />
      ) : null}
    </span>
  );
}

/**
 * Bottom sheet on a phone, dialog on a computer. The browser's own <dialog>
 * keeps focus inside, closes on Escape and, on Android, on the Back gesture.
 */
export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const { dragY, dragging, ...drag } = useSheetDismiss(ref, true, onClose);

  useEffect(() => {
    ref.current?.showModal();
  }, []);
  // Closing before it leaves the page is what puts focus back.
  useLayoutEffect(() => {
    const dialog = ref.current;
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      {...drag}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="plan-sheet mx-auto mt-auto mb-0 w-full max-w-lg rounded-t-[1.75rem] bg-[var(--card)] text-[var(--ink)] shadow-lg outline-none backdrop:bg-[var(--ink)]/40 lg:my-auto lg:rounded-[1.75rem]"
      style={{
        transform: dragY ? `translateY(${dragY}px)` : undefined,
        transition: dragging ? "none" : "transform 180ms",
      }}
    >
      <div className="flex max-h-[85dvh] flex-col pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div data-sheet-handle className="flex h-8 shrink-0 items-center justify-center lg:hidden">
          <span className="h-1 w-10 rounded-full bg-[var(--ink-faint)]" />
        </div>
        <div data-sheet-chrome className="flex shrink-0 items-start justify-between gap-3 px-5 pb-3 lg:pt-5">
          <h2 id={titleId} className="pt-2 text-xl font-medium leading-snug" style={{ fontFamily: DISPLAY_FONT }}>
            {title}
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className={`grid size-12 shrink-0 place-items-center rounded-full bg-[var(--chip)] ${FOCUS}`}
          >
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
