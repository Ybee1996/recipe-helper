"use client";

import { useState } from "react";
import { FOCUS, Icon, Sheet, plural, pounds } from "@/components/PlanControls";
import { guessFactor, type PriceCheck } from "@/lib/price-checks";
import { SHOPS, forgetPrice } from "@/lib/prices";
import { withQuality } from "@/lib/standards";

/** What the household's own shops have taught the app, and a way to undo it. */
export function LearnedPrices({ checks, onForgot }: { checks: readonly PriceCheck[]; onForgot: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!checks.length) return null;

  async function forget(check: PriceCheck, key: string) {
    setBusy(key);
    setError(null);
    try {
      await forgetPrice(check);
      await onForgot();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t remove that.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className={`mt-3 flex min-h-12 w-full items-center justify-between gap-3 border-t border-[var(--line)] pt-3 text-left text-sm font-semibold ${FOCUS}`}
      >
        {plural(checks.length, "price")} learned from your shops
        <span aria-hidden="true">›</span>
      </button>
      {open ? (
        <Sheet title="Learned from your shops" onClose={() => setOpen(false)}>
          <div data-sheet-scroll className="space-y-5 overflow-y-auto overscroll-contain px-5 pb-2">
            {error ? (
              <p role="alert" className="text-sm font-semibold text-[var(--danger)]">
                {error}
              </p>
            ) : null}
            {SHOPS.map(({ id, label }) => {
              const mine = checks
                .filter(({ shop }) => shop === id)
                .sort((a, b) => a.item.localeCompare(b.item) || b.at.localeCompare(a.at));
              if (!mine.length) return null;
              const percent = Math.round((guessFactor(checks, id) - 1) * 100);
              return (
                <section key={id}>
                  <h3 className="font-semibold">{label}</h3>
                  {percent ? (
                    <p className="text-sm text-[var(--muted)]">
                      Estimates here were too {percent > 0 ? "low" : "high"}, so the rest are now {Math.abs(percent)}%{" "}
                      {percent > 0 ? "higher" : "lower"}.
                    </p>
                  ) : null}
                  <ul className="mt-2 divide-y divide-[var(--line)]">
                    {mine.map((check) => {
                      const key = `${check.shop}|${check.item}|${check.pack}`;
                      const name = withQuality(check.item, check.standard ?? undefined);
                      return (
                        <li key={key} className="flex items-center gap-3 py-1">
                          <span className="min-w-0 flex-1">
                            <span className="block font-semibold">{name}</span>
                            {check.pack !== name ? (
                              <span className="line-clamp-2 text-xs text-[var(--muted)]">{check.pack}</span>
                            ) : null}
                          </span>
                          <span className="shrink-0 font-semibold tabular-nums">{pounds(check.pence)}</span>
                          <button
                            type="button"
                            disabled={busy !== null}
                            aria-label={`Forget ${check.pack} at ${label}`}
                            onClick={() => void forget(check, key)}
                            className={`grid size-12 shrink-0 place-items-center rounded-full text-[var(--muted)] disabled:opacity-40 ${FOCUS}`}
                          >
                            <Icon name="close" size={18} />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>
        </Sheet>
      ) : null}
    </>
  );
}
