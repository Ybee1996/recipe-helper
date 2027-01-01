"use client";

import { useState } from "react";
import { FOCUS, MAIN_BUTTON, MoneyInput, QUIET_BUTTON, Sheet, Stepper } from "@/components/PlanControls";
import type { ShoppedLine, Swap } from "@/lib/price-checks";
import { withQuality } from "@/lib/standards";

const FIELD = `mt-1 min-h-12 w-full rounded-2xl border border-[var(--ink-faint)] bg-[var(--card)] px-3 text-base ${FOCUS}`;

/** What was really bought, when it wasn't the product suggested. */
export function SwapSheet({
  line,
  swap,
  paid,
  onSave,
  onClear,
  onClose,
}: {
  line: ShoppedLine;
  swap: Swap | undefined;
  /** Total for the line as it stands. */
  paid: number;
  onSave: (swap: Swap, paid: number) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const each = line.unit === "each";
  const perItem = line.perItem ?? 1;
  const item = withQuality(line.item, line.standard);
  const [name, setName] = useState(swap?.name ?? "");
  const [size, setSize] = useState(String(Math.round(((swap?.size ?? line.size) / perItem) * 10) / 10));
  const [count, setCount] = useState(swap?.count ?? line.count);
  const [pence, setPence] = useState<number | null>(paid);
  const [tried, setTried] = useState(false);

  const amount = Number(size.replace(",", "."));
  const goodSize = amount > 0 && amount <= 20_000;
  const ready = goodSize && pence !== null;
  const save = () => {
    setTried(true);
    if (ready) onSave({ name: name.trim().slice(0, 200) || item, size: amount * perItem, count }, pence);
  };
  const problem = (show: boolean, id: string, text: string) =>
    show ? (
      <p id={id} className="mt-1 text-sm font-semibold text-[var(--danger)]">
        {text}
      </p>
    ) : null;

  return (
    <Sheet title={`What ${item.toLowerCase()} did you buy?`} onClose={onClose}>
      <div
        data-sheet-scroll
        className="space-y-4 overflow-y-auto overscroll-contain px-5"
        onKeyDown={(e) => {
          if (e.key !== "Enter" || !(e.target instanceof HTMLInputElement)) return;
          e.preventDefault();
          e.stopPropagation();
          save();
        }}
      >
        <label className="block text-sm font-semibold">
          Name on the pack <span className="font-normal text-[var(--muted)]">(optional)</span>
          <input
            type="text"
            value={name}
            maxLength={200}
            autoComplete="off"
            placeholder={line.pack}
            onChange={(e) => setName(e.target.value)}
            className={`${FIELD} font-normal`}
          />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-semibold">
              {each ? `${line.sold ? `${line.sold[0].toUpperCase()}${line.sold.slice(1)}s` : "How many"} in a pack` : "Pack size, g or ml"}
              <input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={size}
                aria-invalid={(tried && !goodSize) || undefined}
                aria-describedby="swap-size-problem"
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setSize(e.target.value)}
                className={FIELD}
              />
            </label>
            {problem(tried && !goodSize, "swap-size-problem", "Enter a number, like 400")}
          </div>
          <div>
            <span aria-hidden="true" className="block text-sm font-semibold">
              Total paid
            </span>
            <MoneyInput
              pence={paid}
              onChange={setPence}
              label={`Total paid for ${item}, in pounds`}
              invalid={tried && pence === null}
              aria-describedby="swap-price-problem"
              enterKeyHint="done"
              className="mt-1 w-full"
            />
            {problem(tried && pence === null, "swap-price-problem", "Enter a price, like 1.45")}
          </div>
        </div>
        <div className="rounded-3xl bg-[var(--tint)]">
          <Stepper label="Packs bought" value={count} min={1} max={20} onChange={setCount} />
        </div>
        <div className="flex flex-col gap-2 pb-1">
          <button type="button" onClick={save} className={MAIN_BUTTON}>
            Use this from now on
          </button>
          {swap ? (
            <button type="button" onClick={onClear} className={QUIET_BUTTON}>
              I bought the one suggested
            </button>
          ) : null}
        </div>
      </div>
    </Sheet>
  );
}
