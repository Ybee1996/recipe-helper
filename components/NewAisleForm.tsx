"use client";

import { useEffect, useId, useRef, useState } from "react";
import { MAX_AISLE_LABEL, aisleKey, cleanAisleLabel } from "@/lib/aisles";

export type NewAisleCandidate = { name: string; aisleLabel: string };

/** Split "dog food, cat litter" (commas, semicolons or new lines) into names. */
export function splitItemNames(text: string): string[] {
  return text
    .split(/[,;\n]/)
    .map((part) => part.replace(/\s+/g, " ").trim().slice(0, 60))
    .filter(Boolean);
}

/**
 * Name a new household aisle and choose what goes in it: items already on the
 * list, and names typed in for things to come.
 */
export function NewAisleForm({
  candidates,
  existingLabels,
  onCreate,
  onCancel,
}: {
  /** To-buy items, one per name, with the aisle each is in now. */
  candidates: NewAisleCandidate[];
  existingLabels: string[];
  onCreate: (label: string, names: string[]) => void;
  onCancel: () => void;
}) {
  const ids = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const [label, setLabel] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [extra, setExtra] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    nameRef.current?.focus({ preventScroll: true });
    nameRef.current?.scrollIntoView({ block: "nearest" });
  }, []);

  function toggle(name: string) {
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const clean = cleanAisleLabel(label);
    if (!clean) {
      setError("Give the aisle a name.");
      nameRef.current?.focus();
      return;
    }
    const lower = clean.toLowerCase();
    if (existingLabels.some((existing) => existing.toLowerCase() === lower)) {
      setError(`There's already an aisle called ${clean}.`);
      nameRef.current?.focus();
      return;
    }
    // One entry per item, whichever way it was chosen.
    const seen = new Set<string>();
    const names = [...picked, ...splitItemNames(extra)].filter((name) => {
      const key = aisleKey(name);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    onCreate(clean, names);
  }

  const errorId = `${ids}-error`;
  const extraHintId = `${ids}-extra-hint`;

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-labelledby={`${ids}-title`}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        // Close the form, not the sheet.
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }}
      className="rounded-xl border border-[var(--line)] bg-[var(--card)] p-3"
    >
      <h4 id={`${ids}-title`} className="pb-2 text-base font-semibold">
        New aisle
      </h4>

      <label htmlFor={`${ids}-name`} className="block pb-1 text-[0.84rem] font-medium text-[var(--muted)]">
        Name
      </label>
      <input
        ref={nameRef}
        id={`${ids}-name`}
        value={label}
        onChange={(e) => {
          setLabel(e.target.value);
          if (error) setError("");
        }}
        placeholder="e.g. Pet, World foods"
        maxLength={MAX_AISLE_LABEL}
        autoComplete="off"
        enterKeyHint="done"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        className="w-full rounded-lg border border-[var(--line)] bg-[var(--card)] px-2.5 py-2 text-base outline-none placeholder:text-[var(--ink-faint)] focus:border-[var(--accent)] focus:ring-[3px] focus:ring-[var(--accent-soft)]"
      />
      {error ? (
        <p id={errorId} role="alert" className="pt-1 text-[0.84rem] font-medium text-[var(--danger)]">
          {error}
        </p>
      ) : null}

      {candidates.length > 0 ? (
        <fieldset className="pt-3">
          <legend className="pb-1 text-[0.84rem] font-medium text-[var(--muted)]">
            Move items from your list
          </legend>
          <ul className="max-h-56 overflow-y-auto rounded-lg border border-[var(--line)]">
            {candidates.map((item) => (
              <li key={item.name} className="border-b border-[var(--line)] last:border-b-0">
                <label className="flex min-h-11 cursor-pointer items-center gap-2.5 px-2.5 py-1.5">
                  <input
                    type="checkbox"
                    checked={picked.has(item.name)}
                    onChange={() => toggle(item.name)}
                    className="h-5 w-5 shrink-0 accent-[var(--accent)]"
                  />
                  <span className="min-w-0 flex-1 leading-snug">
                    {item.name}
                    <span className="block text-[0.78rem] text-[var(--ink-faint)]">
                      now in {item.aisleLabel}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      ) : null}

      <label htmlFor={`${ids}-extra`} className="block pb-1 pt-3 text-[0.84rem] font-medium text-[var(--muted)]">
        {candidates.length > 0 ? "Other items for this aisle" : "Items for this aisle"}
      </label>
      <textarea
        id={`${ids}-extra`}
        value={extra}
        onChange={(e) => setExtra(e.target.value)}
        rows={2}
        placeholder="e.g. dog food, cat litter"
        aria-describedby={extraHintId}
        className="w-full resize-none rounded-lg border border-[var(--line)] bg-[var(--card)] px-2.5 py-2 text-base outline-none placeholder:text-[var(--ink-faint)] focus:border-[var(--accent)] focus:ring-[3px] focus:ring-[var(--accent-soft)]"
      />
      <p id={extraHintId} className="pt-0.5 text-[0.78rem] text-[var(--ink-faint)]">
        Separate with commas. Items you add later with these names will go here.
      </p>

      <div className="flex justify-end gap-2 pt-3">
        <button
          type="button"
          onClick={onCancel}
          className="min-h-11 rounded-lg px-3 text-[0.84rem] font-semibold text-[var(--muted)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] lg:hover:text-[var(--ink)]"
        >
          Cancel
        </button>
        <button
          type="submit"
          className="min-h-11 rounded-lg bg-[var(--accent)] px-4 text-[0.84rem] font-semibold text-white outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)] lg:hover:bg-[var(--accent-dark)]"
        >
          Add aisle
        </button>
      </div>
    </form>
  );
}
