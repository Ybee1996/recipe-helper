"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  MAX_AISLE_LABEL,
  aisleKey,
  cleanAisleLabel,
  type AisleId,
  type CustomAisle,
} from "@/lib/aisles";

export type AisleCandidate = { name: string; aisleId: AisleId; aisleLabel: string };

/** Split "dog food, cat litter" (commas, semicolons or new lines) into phrases. */
export function splitPhrases(text: string): string[] {
  return text
    .split(/[,;\n]/)
    .map((part) => part.replace(/\s+/g, " ").trim().slice(0, 60))
    .filter(Boolean);
}

/**
 * Create or edit a household aisle: its name, keywords that catch matching
 * items, and items on the list to move in now.
 */
export function AisleForm({
  editing,
  candidates,
  existingLabels,
  onSubmit,
  onCancel,
  onDelete,
}: {
  /** The aisle being edited; omit to create one. */
  editing?: CustomAisle;
  /** To-buy items, one per name, with the aisle each is in now. */
  candidates: AisleCandidate[];
  /** Every aisle's name, to stop duplicates. */
  existingLabels: string[];
  onSubmit: (label: string, keywords: string[], names: string[]) => void;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const ids = useId();
  const rootRef = useRef<HTMLFormElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const [label, setLabel] = useState(editing?.label ?? "");
  const [keywords, setKeywords] = useState(editing?.keywords.join(", ") ?? "");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");

  const movable = editing ? candidates.filter((c) => c.aisleId !== editing.id) : candidates;

  useEffect(() => {
    rootRef.current?.scrollIntoView({ block: "nearest" });
    nameRef.current?.focus({ preventScroll: true });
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
    const own = editing?.label.toLowerCase();
    if (existingLabels.some((existing) => existing.toLowerCase() === lower && existing.toLowerCase() !== own)) {
      setError(`There's already an aisle called ${clean}.`);
      nameRef.current?.focus();
      return;
    }
    const seen = new Set<string>();
    const names = [...picked].filter((name) => {
      const key = aisleKey(name);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    onSubmit(clean, splitPhrases(keywords), names);
  }

  const title = editing ? `Edit ${editing.label}` : "New aisle";
  const errorId = `${ids}-error`;
  const keywordHintId = `${ids}-keyword-hint`;
  const fieldClass =
    "w-full rounded-lg border border-[var(--line)] bg-[var(--card)] px-2.5 py-2 text-base outline-none placeholder:text-[var(--ink-faint)] focus:border-[var(--accent)] focus:ring-[3px] focus:ring-[var(--accent-soft)]";
  const labelClass = "block pb-1 text-[0.84rem] font-medium text-[var(--muted)]";

  return (
    <form
      ref={rootRef}
      onSubmit={submit}
      noValidate
      aria-labelledby={`${ids}-title`}
      data-aisle-form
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
        {title}
      </h4>

      <label htmlFor={`${ids}-name`} className={labelClass}>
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
        className={fieldClass}
      />
      {error ? (
        <p id={errorId} role="alert" className="pt-1 text-[0.84rem] font-medium text-[var(--danger)]">
          {error}
        </p>
      ) : null}

      <label htmlFor={`${ids}-keywords`} className={`${labelClass} pt-3`}>
        Keywords
      </label>
      <textarea
        id={`${ids}-keywords`}
        value={keywords}
        onChange={(e) => setKeywords(e.target.value)}
        rows={2}
        placeholder="e.g. dog food, cat litter"
        aria-describedby={keywordHintId}
        className={`${fieldClass} resize-none`}
      />
      <p id={keywordHintId} className="pt-0.5 text-[0.78rem] text-[var(--ink-faint)]">
        Separate with commas. Any item containing one goes here: &ldquo;dog food&rdquo;
        catches &ldquo;Pedigree dog food&rdquo;.
      </p>

      {movable.length > 0 ? (
        <fieldset className="mt-3">
          <legend className={labelClass}>Move items from your list</legend>
          <ul className="max-h-56 overflow-y-auto rounded-lg border border-[var(--line)]">
            {movable.map((item) => (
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

      <div className="flex items-center gap-2 pt-3">
        {onDelete ? (
          <button
            type="button"
            onClick={onDelete}
            className="min-h-11 rounded-lg px-2 text-[0.84rem] font-semibold text-[var(--danger)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            Delete aisle
          </button>
        ) : null}
        <div className="ml-auto flex gap-2">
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
            {editing ? "Save" : "Add aisle"}
          </button>
        </div>
      </div>
    </form>
  );
}
