"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CARD, DISPLAY_FONT, FOCUS, MoneyInput, pounds } from "@/components/PlanControls";
import { SwapSheet } from "@/components/SwapSheet";
import { useShoppingList } from "@/components/ShoppingListProvider";
import { expectedPence } from "@/lib/price-checks";
import { SHOPS } from "@/lib/prices";
import { PLAN_KEY, parsePlan, type Shopped } from "@/lib/saved-plan";
import { withQuality } from "@/lib/standards";

/** Line total as it stands: changed, left alone, or 0 for not bought. */
export const paidPence = (shopped: Shopped, i: number) =>
  shopped.paid[i] === undefined ? expectedPence(shopped.lines[i], shopped.usedCard) : (shopped.paid[i] ?? 0);

export const paidTotal = (shopped: Shopped) =>
  shopped.lines.reduce((sum, _, i) => sum + paidPence(shopped, i), 0);

/** Shown on the shopping list once things are being ticked off. */
export function PriceCheckPrompt() {
  const { closeList } = useShoppingList();
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    const { shopped } = parsePlan(localStorage.getItem(PLAN_KEY));
    setWaiting(shopped !== null && !shopped.checked);
  }, []);
  if (!waiting) return null;
  return (
    <Link
      href="/plan?step=check"
      onClick={closeList}
      data-sheet-chrome
      className={`mx-5 mt-3 flex min-h-12 shrink-0 items-center justify-between gap-3 rounded-2xl bg-[var(--plan-soft)] px-4 text-sm font-semibold ${FOCUS}`}
    >
      Finished shopping? Check the prices
      <span aria-hidden="true">›</span>
    </Link>
  );
}

/** Everything starts as right, so only the wrong prices need touching. */
export function PriceCheck({
  shopped,
  onChange,
  bad,
  setBad,
}: {
  shopped: Shopped;
  onChange: (next: Shopped) => void;
  /** Lines whose typed price can't be read. */
  bad: ReadonlySet<number>;
  setBad: (next: (current: ReadonlySet<number>) => ReadonlySet<number>) => void;
}) {
  const shop = SHOPS.find(({ id }) => id === shopped.shop)!;
  const setPaid = (i: number, pence: number | null | undefined) => {
    const paid = { ...shopped.paid };
    if (pence === undefined) delete paid[i];
    else paid[i] = pence;
    onChange({ ...shopped, paid });
  };
  const mark = (i: number, problem: boolean) =>
    setBad((current) => {
      const next = new Set(current);
      if (problem) next.add(i);
      else next.delete(i);
      return next;
    });
  const [swapping, setSwapping] = useState<number | null>(null);
  const guesses = shopped.lines.filter((line) => line.estimate).length;
  const row = (line: Shopped["lines"][number], i: number) => {
    const bought = shopped.paid[i] !== null;
    const expected = expectedPence(line, shopped.usedCard);
    const swap = bought ? shopped.swaps[i] : undefined;
    const changed = bought && (shopped.paid[i] !== undefined || swap !== undefined);
    const count = (swap ?? line).count;
    return (
      <li key={i} className={`px-4 py-2.5 ${changed ? "bg-[var(--plan-soft)]/50" : ""}`}>
        <div className="flex items-center gap-3">
        <label className="flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            checked={bought}
            onChange={(e) => {
              mark(i, false);
              setPaid(i, e.target.checked ? undefined : null);
            }}
            aria-label={`Bought ${withQuality(line.item, line.standard)}`}
            className="size-6 shrink-0 accent-[var(--accent)]"
          />
          <span className="min-w-0">
            <span className={`block font-semibold ${bought ? "" : "text-[var(--muted)]"}`}>{withQuality(line.item, line.standard)}</span>
            <span className="line-clamp-2 text-xs text-[var(--muted)]">
              {!bought ? "Didn’t buy this" : `${count > 1 ? `${count} × ` : ""}${swap ? swap.name : line.pack === withQuality(line.item, line.standard) ? "Price was a guess" : line.pack}`}
            </span>
            {bad.has(i) ? (
              <span className="block text-xs font-semibold text-[var(--danger)]">Enter a price, like 1.45</span>
            ) : changed ? (
              <span className="block text-xs font-semibold text-[var(--plan)]">We said {pounds(expected)}</span>
            ) : null}
          </span>
        </label>
        <span className="shrink-0 text-center">
          <MoneyInput
            key={`${bought} ${swap?.name} ${swap?.count}`}
            pence={paidPence(shopped, i) || expected}
            disabled={!bought}
            invalid={bad.has(i)}
            label={`Paid for ${count > 1 ? `all ${count} ` : ""}${withQuality(line.item, line.standard)}, in pounds`}
            enterKeyHint="next"
            onChange={(pence) => {
              mark(i, pence === null);
              if (pence !== null) setPaid(i, pence === expected ? undefined : pence);
            }}
            className="w-24"
          />
          {count > 1 ? <span className="block text-xs text-[var(--muted)]">for {count}</span> : null}
        </span>
        </div>
        {bought && line.unit ? (
          <button
            type="button"
            aria-haspopup="dialog"
            aria-label={`${swap ? "Change what" : "Bought a different"} ${withQuality(line.item, line.standard)}${swap ? " you bought" : ""}`}
            onClick={() => setSwapping(i)}
            className={`ml-9 min-h-11 text-sm font-semibold text-[var(--plan)] underline underline-offset-4 ${FOCUS}`}
          >
            {swap ? "Change" : "Bought a different one?"}
          </button>
        ) : null}
      </li>
    );
  };
  const group = (title: string, note: string, from: number, to: number) =>
    to > from ? (
      <section>
        <h2 className="text-xl font-medium" style={{ fontFamily: DISPLAY_FONT }}>
          {title}
        </h2>
        <p className="text-sm text-[var(--muted)]">{note}</p>
        <ul className={`mt-3 divide-y divide-[var(--line)] overflow-hidden ${CARD}`}>
          {shopped.lines.slice(from, to).map((line, j) => row(line, from + j))}
        </ul>
      </section>
    ) : null;

  return (
    <div
      className="space-y-6"
      // Enter moves to the next price; only the button saves.
      onKeyDown={(e) => {
        if (e.key !== "Enter" || !(e.target instanceof HTMLInputElement)) return;
        e.preventDefault();
        const fields = [...e.currentTarget.querySelectorAll<HTMLInputElement>("input[type=text]:enabled")];
        const next = fields[fields.indexOf(e.target) + 1];
        if (next) next.focus();
        else e.target.blur();
      }}
    >
      {shop.card && shopped.lines.some((line) => line.cardPence) ? (
        <label className={`flex min-h-14 cursor-pointer items-center justify-between gap-3 px-4 font-semibold ${CARD}`}>
          I used my {shop.card} card
          <input
            type="checkbox"
            checked={shopped.usedCard}
            onChange={(e) => onChange({ ...shopped, usedCard: e.target.checked })}
            className="size-6 accent-[var(--accent)]"
          />
        </label>
      ) : null}
      {group("Check these first", "These were estimates, so they’re the likeliest to be wrong.", 0, guesses)}
      {group(
        guesses ? "Everything else" : "What you bought",
        "Untick anything you didn’t buy.",
        guesses,
        shopped.lines.length,
      )}
      {swapping !== null ? (
        <SwapSheet
          line={shopped.lines[swapping]}
          swap={shopped.swaps[swapping]}
          paid={paidPence(shopped, swapping)}
          onClose={() => setSwapping(null)}
          onSave={(swap, pence) => {
            mark(swapping, false);
            onChange({
              ...shopped,
              swaps: { ...shopped.swaps, [swapping]: swap },
              paid: { ...shopped.paid, [swapping]: pence },
            });
            setSwapping(null);
          }}
          onClear={() => {
            const { [swapping]: _swap, ...swaps } = shopped.swaps;
            const { [swapping]: _paid, ...paid } = shopped.paid;
            onChange({ ...shopped, swaps, paid });
            setSwapping(null);
          }}
        />
      ) : null}
    </div>
  );
}
