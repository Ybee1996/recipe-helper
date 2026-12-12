"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CENTRE_FOCUS, clampFocus, focusPosition } from "@/lib/image-focus";
import type { ImageFocus } from "@/lib/types";

const PREVIEWS = [
  { label: "Lists", className: "w-14" },
  { label: "Phone", className: "w-[4.667rem]" },
  { label: "Cards", className: "w-[6.222rem]" },
] as const;

/**
 * Full-screen "tap what matters" picker. Replaces free-form cropping: we keep
 * the whole photo and every display slot fills its own shape around the
 * focus, so one choice works for squares, 4:3 and 16:9 alike.
 */
export function FocusPicker({
  src,
  initial,
  busy = false,
  onCancel,
  onSave,
}: {
  src: string;
  initial?: ImageFocus | null;
  busy?: boolean;
  onCancel: () => void;
  onSave: (focus: ImageFocus) => void | Promise<void>;
}) {
  const [focus, setFocus] = useState<ImageFocus>(initial ?? CENTRE_FOCUS);
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);
  const dragging = useRef(false);
  const titleId = useId();
  const helpId = useId();

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  function focusFromPointer(e: React.PointerEvent) {
    const rect = imgRef.current?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return;
    setFocus(
      clampFocus(
        ((e.clientX - rect.left) / rect.width) * 100,
        ((e.clientY - rect.top) / rect.height) * 100,
      ),
    );
  }

  function onPointerDown(e: React.PointerEvent) {
    if (busy) return;
    dragging.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    focusFromPointer(e);
  }

  function onPointerMove(e: React.PointerEvent) {
    if (dragging.current) focusFromPointer(e);
  }

  function onPointerEnd() {
    dragging.current = false;
  }

  function onKeyDown(e: React.KeyboardEvent) {
    const step = e.shiftKey ? 10 : 2;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const move = moves[e.key];
    if (!move) return;
    e.preventDefault();
    setFocus((f) => clampFocus(f.x + move[0], f.y + move[1]));
  }

  const position = focusPosition(focus);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col overscroll-none bg-[var(--paper)]"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !busy) onCancel();
      }}
    >
      <div className="flex items-center justify-between gap-3 px-4 pb-1 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <h2
          id={titleId}
          className="text-lg font-semibold"
          style={{ fontFamily: "var(--font-display), Georgia, serif" }}
        >
          Photo focus
        </h2>
        <button
          type="button"
          disabled={busy}
          onClick={onCancel}
          className="min-h-11 rounded-xl px-3 text-sm font-semibold text-[var(--muted)] disabled:opacity-50"
        >
          Cancel
        </button>
      </div>
      <p id={helpId} className="px-4 text-sm text-[var(--muted)]">
        Tap the part that matters most. Every view keeps it in frame.
      </p>

      <div className="flex min-h-0 flex-1 items-center justify-center px-4 py-4">
        <div
          tabIndex={0}
          role="group"
          aria-label="Focus point. Use the arrow keys to move it."
          aria-describedby={helpId}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onKeyDown={onKeyDown}
          className="relative max-h-full max-w-full cursor-crosshair touch-none select-none rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--paper)]"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            ref={imgRef}
            src={src}
            alt=""
            draggable={false}
            onLoad={() => setLoaded(true)}
            className="block max-h-[calc(100dvh-19rem)] max-w-full rounded-xl [image-orientation:none]"
          />
          {loaded ? (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute grid size-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-[3px] border-white shadow-[0_0_0_1.5px_rgba(28,23,20,0.45),0_2px_8px_rgba(28,23,20,0.35)]"
              style={{ left: `${focus.x}%`, top: `${focus.y}%` }}
            >
              <span className="size-1.5 rounded-full bg-white shadow-[0_0_0_1px_rgba(28,23,20,0.45)]" />
            </span>
          ) : null}
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        Focus {Math.round(focus.x)}% across, {Math.round(focus.y)}% down
      </p>

      <div className="flex items-end justify-center gap-4 px-4">
        {PREVIEWS.map((preview) => (
          <figure key={preview.label} className="m-0 flex flex-col items-center gap-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt=""
              draggable={false}
              className={`h-14 ${preview.className} rounded-lg bg-[var(--chip)] object-cover [image-orientation:none]`}
              style={{ objectPosition: position }}
            />
            <figcaption className="text-xs font-semibold text-[var(--muted)]">
              {preview.label}
            </figcaption>
          </figure>
        ))}
      </div>

      <div className="flex items-center gap-3 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4">
        <button
          type="button"
          disabled={busy}
          onClick={() => setFocus(CENTRE_FOCUS)}
          className="min-h-12 rounded-2xl px-4 text-sm font-semibold text-[var(--muted)] disabled:opacity-50"
        >
          Centre
        </button>
        <button
          type="button"
          disabled={busy || !loaded}
          onClick={() => void onSave(focus)}
          className="min-h-12 flex-1 rounded-2xl bg-[var(--accent)] text-base font-bold text-white outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)] focus-visible:ring-offset-2 disabled:opacity-60"
        >
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </div>
  );
}
