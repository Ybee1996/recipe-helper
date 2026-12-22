"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { INITIAL_SYNC_STATE, syncMessage, syncStatus } from "@/lib/sync-status";

/** Saves usually take well under a second; don't flash up for those. */
const SLOW_MS = 4000;

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** One line saying what isn't synced; nothing at all when everything is. */
export function SyncStatus({ className = "" }: { className?: string }) {
  const state = useSyncExternalStore(
    syncStatus.subscribe,
    syncStatus.getState,
    () => INITIAL_SYNC_STATE,
  );
  const pathname = usePathname();
  const busy = state.waiting > 0;
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy) return;
    const timer = window.setTimeout(() => setSlow(true), SLOW_MS);
    return () => {
      window.clearTimeout(timer);
      setSlow(false);
    };
  }, [busy]);

  const message = syncMessage(state, slow);
  const shown = message !== null;

  // Safari doesn't hold the scroll position when something appears above, so
  // stop the recipe someone is reading from jumping.
  const ref = useRef<HTMLDivElement | null>(null);
  const height = useRef(0);
  useIsoLayoutEffect(() => {
    const next = ref.current?.offsetHeight ?? 0;
    const change = next - height.current;
    height.current = next;
    if (change && window.scrollY > 0 && !CSS.supports("overflow-anchor", "auto")) {
      window.scrollBy(0, change);
    }
  }, [shown]);

  return (
    // Always present, so screen readers announce the text when it appears.
    <div ref={ref} role="status" className={className}>
      {message ? (
        <div className="px-4 pt-2">
          <p
            className={`flex min-h-8 items-center justify-center gap-2 rounded-full px-3 text-[0.8rem] font-semibold ${
              message.tone === "warn"
                ? "bg-[var(--accent-soft)] text-[var(--accent-dark)]"
                : "bg-[var(--chip)] text-[var(--muted)]"
            }`}
          >
            <span>{message.text}</span>
            {message.detail ? (
              <span aria-hidden="true" className="tabular-nums">
                {message.detail}
              </span>
            ) : null}
            {message.action === "sign-in" ? (
              <Link
                href={`/login?from=${encodeURIComponent(pathname)}`}
                prefetch={false}
                className="-my-1 py-2 underline outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                Sign in
              </Link>
            ) : null}
            {message.action === "dismiss" ? (
              <button
                type="button"
                onClick={() => syncStatus.update({ refused: 0 })}
                className="-my-1 py-2 underline outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                Dismiss
              </button>
            ) : null}
          </p>
        </div>
      ) : null}
    </div>
  );
}
