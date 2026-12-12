"use client";

import { forwardRef, useEffect, useState } from "react";

function NoteIcon() {
  return (
    <svg
      width="32"
      height="32"
      viewBox="0 0 18 18"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M5.5 2.75h7A1.25 1.25 0 0 1 13.75 4v11A1.25 1.25 0 0 1 12.5 16.25h-7A1.25 1.25 0 0 1 4.25 15V4A1.25 1.25 0 0 1 5.5 2.75Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M7 6.5h4M7 9h4M7 11.5h2.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function PencilIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 18 18"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M11.6 3.35a1.4 1.4 0 0 1 2 0l.95.95a1.4 1.4 0 0 1 0 2L7.1 13.75 3.5 14.5l.75-3.6 7.35-7.55Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M10.4 4.55 13.45 7.6"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

const editButtonClass =
  "inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full p-1.5 transition-colors hover:bg-[var(--chip)]";

export function NoteEditButton({
  label,
  onClick,
  hasNote = false,
  expanded = false,
}: {
  label: string;
  onClick: () => void;
  hasNote?: boolean;
  expanded?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-expanded={expanded}
      className={`${editButtonClass} ${
        hasNote
          ? "text-[var(--accent)] hover:text-[var(--accent-dark)]"
          : "text-[var(--muted)] hover:text-[var(--accent)]"
      }`}
    >
      <NoteIcon />
    </button>
  );
}

export const RecipeNote = forwardRef<
  HTMLElement,
  {
    note: string | null;
    recipeEditing: boolean;
    editingNote: boolean;
    onEditingNoteChange: (editing: boolean) => void;
    onClose?: () => void;
    onChange: (text: string | null) => void;
    onSave: (text: string | null) => Promise<boolean>;
    /** "card": always-visible note inside the phone "Your take" card. */
    variant?: "default" | "card";
  }
>(function RecipeNote(
  {
    note,
    recipeEditing,
    editingNote,
    onEditingNoteChange,
    onClose,
    onChange,
    onSave,
    variant = "default",
  },
  ref,
) {
  const card = variant === "card";
  const existing = (note ?? "").trim();
  const [draft, setDraft] = useState(note ?? "");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!editingNote) setDraft(note ?? "");
  }, [note, editingNote]);

  function cancelEditing() {
    setDraft(note ?? "");
    onEditingNoteChange(false);
    if (!existing) onClose?.();
  }

  async function saveNote() {
    if (saving) return;
    setSaving(true);
    const trimmed = draft.trim();
    const next = trimmed || null;
    const ok = await onSave(next);
    setSaving(false);
    if (!ok) return;
    onChange(next);
    onEditingNoteChange(false);
    if (!next) onClose?.();
  }

  if (recipeEditing) {
    if (!existing) return null;
    return (
      <section ref={ref} className="mt-6 scroll-mt-24 outline-none lg:scroll-mt-8" tabIndex={-1}>
        <h2 className="text-lg font-semibold">Note</h2>
        <p className="mt-2 whitespace-pre-wrap text-[0.98rem] leading-relaxed text-[var(--muted)] italic">
          {existing}
        </p>
      </section>
    );
  }

  if (editingNote) {
    return (
      <section
        ref={ref}
        className={`${card ? "" : "mt-4 "}scroll-mt-24 outline-none lg:scroll-mt-8`}
        tabIndex={-1}
      >
        <div className="flex items-center justify-between gap-2">
          <h2
            className={
              card
                ? "text-[0.8125rem] font-semibold text-[var(--muted)]"
                : "text-sm font-semibold"
            }
          >
            Note
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={cancelEditing}
              className="rounded-full bg-[var(--chip)] px-2.5 py-1 text-xs font-semibold disabled:opacity-50 lg:transition-colors lg:hover:bg-[var(--line)]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void saveNote()}
              className="rounded-full bg-[var(--ink)] px-2.5 py-1 text-xs font-semibold text-[var(--paper)] disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={3}
          autoFocus
          placeholder="Swaps, leftovers, what you'd change next time…"
          className="mt-2 w-full rounded-2xl border border-[var(--line)] bg-[var(--card)] px-3 py-3 text-[0.95rem] leading-relaxed outline-none ring-[var(--accent)] focus:ring-2"
        />
      </section>
    );
  }

  if (card) {
    if (!existing) {
      return (
        <button
          type="button"
          onClick={() => onEditingNoteChange(true)}
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#d9ccb6] text-sm font-semibold text-[var(--muted)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          Add a note
        </button>
      );
    }
    return (
      <section ref={ref} className="outline-none" tabIndex={-1}>
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[0.8125rem] font-semibold text-[var(--muted)]">Note</h3>
          <button
            type="button"
            onClick={() => onEditingNoteChange(true)}
            aria-label="Edit note"
            className="-mr-2 inline-flex min-h-11 items-center gap-1.5 rounded-full px-2 text-[0.8125rem] font-bold text-[var(--accent-dark)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <PencilIcon size={14} />
            Edit
          </button>
        </div>
        <p className="-mt-1 whitespace-pre-wrap text-[0.95rem] leading-relaxed text-[var(--ink)]">
          {existing}
        </p>
      </section>
    );
  }

  return (
    <section ref={ref} className="mt-4 scroll-mt-24 outline-none lg:scroll-mt-8" tabIndex={-1}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[0.72rem] font-semibold uppercase tracking-[0.14em] text-[var(--ink-faint)]">
          Note
        </h2>
        <button
          type="button"
          onClick={() => onEditingNoteChange(true)}
          aria-label={existing ? "Edit note" : "Write note"}
          title={existing ? "Edit note" : "Write note"}
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-[var(--muted)] transition-colors hover:bg-[var(--chip)] hover:text-[var(--accent)]"
        >
          <PencilIcon />
        </button>
      </div>
      {existing ? (
        <p
          className="mt-1 whitespace-pre-wrap border-l-2 border-[var(--accent-soft)] pl-3.5 text-[1.02rem] leading-relaxed text-[var(--ink)]"
          style={{ fontFamily: "var(--font-display), Georgia, serif" }}
        >
          {existing}
        </p>
      ) : (
        <p className="mt-1 border-l-2 border-[var(--line)] pl-3.5 text-[0.95rem] leading-relaxed text-[var(--muted)] italic">
          No note yet. Tap the pencil to add one.
        </p>
      )}
    </section>
  );
});
