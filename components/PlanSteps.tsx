"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  CARD,
  Chips,
  DISPLAY_FONT,
  FOCUS,
  Icon,
  MAIN_BUTTON,
  MoneyInput,
  OneOf,
  QUIET_BUTTON,
  Sheet,
  Stepper,
  Thumb,
  plural,
  pounds,
} from "@/components/PlanControls";
import { LearnedPrices } from "@/components/LearnedPrices";
import { useCategories } from "@/components/CategoriesProvider";
import type { Basket } from "@/lib/basket";
import { cookMinutes } from "@/lib/cook-time";
import { recipeLink } from "@/lib/recipe-link";
import { formatDayHeading, toCalendarDate, todayDate } from "@/lib/calendar";
import { budgetStatus, eveningsFor, type PlanItem, type PlanRules } from "@/lib/planner";
import { cheapestShop, compareShops, mostlyGuessed, totalFor } from "@/lib/compare-shops";
import type { PriceSnapshot, ShopId } from "@/lib/prices";
import { MAX_NIGHTS, MAX_PEOPLE, MAX_SERVES } from "@/lib/saved-plan";
import { QUALITY_WORD, STANDARDS, withQuality, type Standard } from "@/lib/standards";
import { PROTEIN_FILTERS, proteinLabel, type DietaryFilter, type Recipe } from "@/lib/types";

const OLD_PRICES_DAYS = 8;

const DIETS: { id: DietaryFilter; label: string }[] = [
  { id: "high_protein", label: "High protein" },
  { id: "dairy_free", label: "Dairy free" },
  { id: "gluten_free", label: "Gluten free" },
  { id: "nut_free", label: "Nut free" },
];

export type PlannedMeal = { recipe: Recipe; locked: boolean; serves: number; dates: string[] };

/** "2 evenings for 2 people", with any odd portions. */
function servesHint(serves: number, people: number) {
  const evenings = eveningsFor(serves, people);
  const spare = serves - evenings * people;
  return `${plural(evenings, "evening")} for ${people}${spare > 0 ? `, ${plural(spare, "portion")} spare` : ""}`;
}

export function PeopleStep({
  rules,
  start,
  meals,
  onPeople,
  onServes,
  onNights,
  onStart,
}: {
  rules: PlanRules;
  start: string;
  meals: number;
  onPeople: (people: number) => void;
  onServes: (serves: number) => void;
  onNights: (nights: number) => void;
  onStart: (date: string | null) => void;
}) {
  const covered = meals * eveningsFor(rules.serves, rules.people);
  return (
    <>
      <div className={`divide-y divide-[var(--line)] ${CARD}`}>
        <Stepper label="People eating" value={rules.people} min={1} max={MAX_PEOPLE} onChange={onPeople} />
        <Stepper
          label="Each meal serves"
          hint={servesHint(rules.serves, rules.people)}
          value={rules.serves}
          min={rules.people}
          max={MAX_SERVES}
          onChange={onServes}
        />
        <Stepper
          label="Evenings to cover"
          value={rules.nights}
          min={1}
          max={MAX_NIGHTS}
          onChange={onNights}
        />
        <label className="flex min-h-18 items-center justify-between gap-3 p-4 font-semibold">
          First evening
          <input
            type="date"
            value={start}
            min={todayDate()}
            onChange={(e) => onStart(e.target.value || null)}
            className={`min-h-12 rounded-2xl bg-[var(--chip)] px-3 text-base font-semibold ${FOCUS}`}
          />
        </label>
      </div>
      <p aria-live="polite" className="mt-4 rounded-2xl bg-[var(--plan-soft)] px-4 py-3 font-semibold">
        {plural(meals, "meal")} to cook, covering {plural(covered, "evening")}
      </p>
    </>
  );
}

export function PricesCard({
  snapshot,
  error,
  progress,
  onUpdate,
  onForgot,
}: {
  snapshot: PriceSnapshot | null;
  error: string | null;
  progress: number | null;
  onUpdate: () => void;
  onForgot: () => Promise<void>;
}) {
  const updated = snapshot?.updated;
  const old = updated ? Date.now() - +new Date(updated) > OLD_PRICES_DAYS * 86_400_000 : false;
  return (
    <section aria-label="Online prices" className={`p-4 ${CARD}`}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold">
            {progress !== null ? `Getting prices, ${Math.round(progress * 100)}%` : "Online prices"}
          </p>
          <p className="text-sm text-[var(--muted)]">
            {progress !== null
              ? "A couple of minutes. Carry on, but keep the app open."
              : updated
                ? `From ${formatDayHeading(toCalendarDate(new Date(updated)))}${old ? ". Getting old" : ""}`
                : snapshot
                  ? "Needed once before the first plan"
                  : error
                    ? "Not loaded"
                    : "Loading…"}
          </p>
        </div>
        {progress === null && (snapshot || error) ? (
          <button type="button" onClick={onUpdate} className={`shrink-0 ${QUIET_BUTTON}`}>
            {updated ? "Update" : "Get prices"}
          </button>
        ) : null}
      </div>
      {progress !== null ? (
        <div
          role="progressbar"
          aria-label="Getting prices"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
          className="mt-3 h-1.5 overflow-hidden rounded-full bg-[var(--chip)]"
        >
          <div
            className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-300"
            style={{ width: `${progress * 100}%` }}
          />
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 text-sm font-semibold text-[var(--danger)]">
          {error}
        </p>
      ) : null}
      <LearnedPrices checks={snapshot?.checks ?? []} onForgot={onForgot} />
    </section>
  );
}

const BUDGET_STEP = 500;

export function BudgetStep({
  budgetPence,
  badBudget,
  onBudget,
  children,
}: {
  budgetPence: number;
  badBudget: boolean;
  onBudget: (pence: number | null) => void;
  children: React.ReactNode;
}) {
  // A new amount from the buttons replaces whatever was half typed.
  const [nudges, setNudges] = useState(0);
  const nudge = (by: 1 | -1) => (
    <button
      type="button"
      aria-label={by > 0 ? "£5 more" : "£5 less"}
      disabled={by > 0 ? budgetPence >= 100_000 : budgetPence <= BUDGET_STEP}
      onClick={() => {
        setNudges((n) => n + 1);
        onBudget(Math.min(100_000, Math.max(BUDGET_STEP, budgetPence + by * BUDGET_STEP)));
      }}
      className={`grid size-12 shrink-0 place-items-center rounded-full bg-[var(--chip)] disabled:opacity-35 ${FOCUS}`}
    >
      <Icon name={by > 0 ? "plus" : "minus"} />
    </button>
  );
  return (
    <div className="space-y-6">
      <section aria-label="Dinner budget">
        <div className={`p-4 ${CARD}`}>
          <div className="flex items-center justify-center gap-3">
            {nudge(-1)}
            <MoneyInput
              key={nudges}
              id="plan-budget"
              pence={budgetPence}
              onChange={onBudget}
              label="Dinner budget, in pounds"
              invalid={badBudget}
              enterKeyHint="next"
              aria-describedby="plan-budget-note"
              className="w-32"
            />
            {nudge(1)}
          </div>
          <p
            id="plan-budget-note"
            role={badBudget ? "alert" : undefined}
            className={`mt-2.5 text-center text-sm ${badBudget ? "font-semibold text-[var(--danger)]" : "text-[var(--muted)]"}`}
          >
            {badBudget ? "Enter an amount, like 40" : "For the whole plan. A little over is fine."}
          </p>
        </div>
      </section>
      {children}
    </div>
  );
}

export function FoodStep({
  rules,
  matches,
  noTime,
  onRules,
}: {
  rules: PlanRules;
  matches: number;
  noTime: number;
  onRules: (next: Partial<PlanRules>) => void;
}) {
  const { categories } = useCategories();
  return (
    <div className="space-y-7">
      <Chips
        legend="Only these"
        hint="Leave blank for anything"
        options={[
          ...PROTEIN_FILTERS.filter((id) => id !== "dessert").map((id) => ({
            id: id as string,
            label: proteinLabel(id),
          })),
          ...categories.map(({ id, label }) => ({ id, label })),
        ]}
        chosen={rules.proteins}
        onChange={(proteins) => onRules({ proteins })}
      />
      <OneOf
        legend="Longest cooking time, in minutes"
        options={[{ id: 0, label: "Any" }, ...[20, 30, 45, 60].map((n) => ({ id: n, label: String(n) }))]}
        chosen={rules.maxMinutes ?? 0}
        onChange={(minutes) => onRules({ maxMinutes: minutes || null })}
      />
      <Chips legend="Diet" options={DIETS} chosen={rules.dietary} onChange={(dietary) => onRules({ dietary })} />
      <Chips
        legend="Free range and organic"
        hint="Costs more, so you may get different dinners for your budget"
        options={STANDARDS}
        chosen={rules.standards}
        onChange={(standards) => onRules({ standards })}
      />
      <p
        aria-live="polite"
        className={`rounded-2xl px-4 py-3 font-semibold ${matches ? "bg-[var(--plan-soft)]" : "bg-[var(--accent-soft)]"}`}
      >
        {matches ? `${plural(matches, "recipe")} to choose from` : "No recipes match. Try fewer choices."}
        {noTime > 0 ? (
          <span className="block text-sm font-normal">
            {noTime === 1 ? "1 cooking time is" : `${noTime} cooking times are`} estimated from the method. Edit a recipe to set
            its real time.
          </span>
        ) : null}
      </p>
    </div>
  );
}

/** Which shop the plan is priced at, and what it would cost elsewhere. */
export function ShopCompare({
  items,
  snapshot,
  standards,
  shop,
  onShop,
}: {
  items: PlanItem[];
  snapshot: PriceSnapshot | null;
  standards: readonly Standard[];
  shop: ShopId;
  onShop: (shop: ShopId) => void;
}) {
  const [open, setOpen] = useState(false);
  const [withCards, setWithCards] = useState(false);
  const totals = useMemo(() => compareShops(items, snapshot, { standards }), [items, snapshot, standards]);
  const sorted = useMemo(() => compareShops(items, snapshot, { standards, withCards }), [items, snapshot, standards, withCards]);
  const current = totals.find(({ id }) => id === shop);
  const best = cheapestShop(totals);
  if (!current) return null;
  const saving = best ? current.pence - best.shop.pence : 0;
  const top = cheapestShop(sorted, withCards);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className={`mb-4 flex min-h-16 w-full items-center justify-between gap-3 px-4 py-3 text-left ${CARD} ${FOCUS}`}
      >
        <span className="min-w-0">
          <span className="block font-semibold">{current.label} prices</span>
          <span className="block text-sm text-[var(--muted)]">
            {current.borrowed
              ? "Based on Aldi’s prices"
              : !best || (saving <= 0 && best.shop.id !== shop)
                ? "Mostly estimated, so hard to compare"
                : saving > 0
                ? `${best.shop.label} ${best.sure ? "is" : "may be"} ${pounds(saving)} cheaper`
                : best.sure
                  ? "The cheapest for these dinners"
                  : "Looks the cheapest for these dinners"}
          </span>
        </span>
        <span className="shrink-0 rounded-full bg-[var(--chip)] px-4 py-2.5 text-sm font-semibold">Compare</span>
      </button>
      {open ? (
        <Sheet title="Compare shops" onClose={() => setOpen(false)}>
          <div data-sheet-scroll className="overflow-y-auto overscroll-contain px-5">
            <p className="text-sm text-[var(--muted)]">The same shopping at each shop. Tap one to use its prices.</p>
            <ul className="mt-3 space-y-2">
              {sorted.map((row) => {
                const chosen = row.id === shop;
                const notes = [
                  row.borrowed
                    ? "Based on Aldi’s prices, as Lidl doesn’t publish its own"
                    : mostlyGuessed(row)
                      ? `Mostly a guess: ${pounds(row.estimatedPence)} is from other shops’ prices`
                      : row.estimatedPence > 0
                      ? `${pounds(row.estimatedPence)} of this is estimated`
                      : null,
                  !withCards && row.card && row.cardPence < row.pence
                    ? `${pounds(row.cardPence)} with ${row.card}`
                    : null,
                ].filter(Boolean);
                return (
                  <li key={row.id}>
                    <button
                      type="button"
                      aria-pressed={chosen}
                      onClick={() => {
                        setOpen(false);
                        if (!chosen) onShop(row.id);
                      }}
                      className={`flex min-h-16 w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left ${FOCUS} ${
                        chosen ? "border-[var(--accent)] bg-[var(--accent-soft)]" : "border-[var(--line)]"
                      }`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-x-2 font-semibold">
                          {row.label}
                          {row.id === top?.shop.id ? (
                            <span className="rounded-full bg-[var(--plan-soft)] px-2 py-0.5 text-xs">
                              {top.sure ? "Cheapest" : "Looks cheapest"}
                            </span>
                          ) : null}
                        </span>
                        {notes.map((note) => (
                          <span key={note} className="block text-sm text-[var(--muted)]">
                            {note}
                          </span>
                        ))}
                      </span>
                      <span className="shrink-0 text-lg font-semibold tabular-nums">{pounds(totalFor(row, withCards))}</span>
                      <span className={`shrink-0 text-[var(--accent)] ${chosen ? "" : "invisible"}`}>
                        <Icon name="tick" />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <label className="mt-2 flex min-h-14 cursor-pointer items-center justify-between gap-3 font-semibold">
              Use Nectar and Clubcard prices
              <input
                type="checkbox"
                checked={withCards}
                onChange={(e) => setWithCards(e.target.checked)}
                className="size-6 accent-[var(--accent)]"
              />
            </label>
            {top && !top.sure ? (
              <p className="pb-2 text-sm text-[var(--muted)]">
                The closest shops are near enough that the estimates could change the order.
              </p>
            ) : null}
          </div>
        </Sheet>
      ) : null}
    </>
  );
}

export function DinnersStep({
  meals,
  people,
  nights,
  stale,
  extra,
  canPlan,
  onTrim,
  onReplan,
  onFill,
  onShuffle,
  onSwap,
  onLock,
  onServes,
  onRemove,
  onAdd,
  recipes,
}: {
  meals: PlannedMeal[];
  people: number;
  nights: number;
  stale: boolean;
  /** Meals beyond what the evenings need. */
  extra: number;
  onTrim: () => void;
  canPlan: boolean;
  onReplan: () => void;
  onFill: () => void;
  onShuffle: () => void;
  onSwap: (index: number) => void;
  onLock: (index: number) => void;
  onServes: (index: number, serves: number) => void;
  onRemove: (index: number) => void;
  onAdd: (id: string) => void;
  recipes: Recipe[];
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const covered = meals.reduce((sum, { dates }) => sum + dates.length, 0);
  const at = meals.findIndex(({ recipe }) => recipe.id === editing);
  const meal = meals[at];
  return (
    <>
      {stale ? (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-3xl bg-[var(--accent-soft)] p-4">
          <p className="text-sm font-semibold">Your choices have changed since these were picked.</p>
          <button type="button" disabled={!canPlan} onClick={onReplan} className={`shrink-0 bg-[var(--card)]! ${QUIET_BUTTON}`}>
            Pick again
          </button>
        </div>
      ) : null}
      <ol className="space-y-3">
        {meals.map(({ recipe, locked, serves, dates }, i) => (
          <li key={recipe.id} className={`p-3 ${CARD}`}>
            <div className="flex gap-3">
              <Thumb recipe={recipe} className="size-20 rounded-2xl" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[var(--muted)]">
                  {formatDayHeading(dates[0])}
                  {recipe.cookTimeMin
                    ? ` · ${recipe.cookTimeMin} min`
                    : cookMinutes(recipe)
                      ? ` · about ${cookMinutes(recipe)} min`
                      : ""}
                </p>
                <h2 className="line-clamp-2 font-semibold leading-snug">{recipe.title}</h2>
                <p className="mt-0.5 text-sm text-[var(--muted)]">
                  Serves {serves}
                  {dates.length > 1 ? `, again ${dates.slice(1).map((d) => formatDayHeading(d).split(" ")[0]).join(", ")}` : ""}
                </p>
              </div>
            </div>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                disabled={locked || !canPlan}
                aria-label={`Swap ${recipe.title}`}
                onClick={() => onSwap(i)}
                className={`flex-1 ${QUIET_BUTTON}`}
              >
                <Icon name="swap" size={18} /> Swap
              </button>
              <button
                type="button"
                aria-pressed={locked}
                aria-label={`Keep ${recipe.title}`}
                onClick={() => onLock(i)}
                className={`flex-1 ${QUIET_BUTTON} ${locked ? "bg-[var(--ink)]! text-[var(--paper)]!" : ""}`}
              >
                <Icon name={locked ? "lock" : "unlock"} size={18} /> {locked ? "Kept" : "Keep"}
              </button>
              <button
                type="button"
                aria-label={`More for ${recipe.title}`}
                aria-haspopup="dialog"
                onClick={() => setEditing(recipe.id)}
                className={`w-12 px-0! ${QUIET_BUTTON}`}
              >
                <Icon name="more" />
              </button>
            </div>
          </li>
        ))}
      </ol>
      {extra > 0 && !stale ? (
        <div className="mt-3 flex items-center justify-between gap-3 rounded-3xl border border-dashed border-[var(--ink-faint)] p-4">
          <p className="text-sm font-semibold">
            These cover {plural(covered, "evening")}. You asked for {nights}.
          </p>
          <button type="button" onClick={onTrim} className={`shrink-0 ${QUIET_BUTTON}`}>
            Remove {extra}
          </button>
        </div>
      ) : null}
      {covered < nights ? (
        <div className="mt-3 flex items-center justify-between gap-3 rounded-3xl border border-dashed border-[var(--ink-faint)] p-4">
          <p className="text-sm font-semibold">
            {plural(nights - covered, "evening")} still to fill
          </p>
          <button type="button" disabled={!canPlan} onClick={onFill} className={`shrink-0 ${QUIET_BUTTON}`}>
            Find dinner
          </button>
        </div>
      ) : null}
      <div className="mt-3 flex gap-2">
        {meals.length < MAX_NIGHTS ? (
          <button type="button" aria-haspopup="dialog" onClick={() => setAdding(true)} className={`flex-1 ${QUIET_BUTTON}`}>
            <Icon name="plus" size={18} /> Add a recipe
          </button>
        ) : null}
        {meals.some(({ locked }) => !locked) ? (
          <button type="button" disabled={!canPlan} onClick={onShuffle} className={`flex-1 ${QUIET_BUTTON}`}>
            <Icon name="swap" size={18} /> Swap all
          </button>
        ) : null}
      </div>
      {meal ? (
        <Sheet title={meal.recipe.title} onClose={() => setEditing(null)}>
          <div className="px-5">
            <div className="rounded-3xl bg-[var(--tint)]">
              <Stepper
                label="Serves"
                hint={servesHint(meal.serves, people)}
                value={meal.serves}
                min={people}
                max={MAX_SERVES}
                onChange={(serves) => onServes(at, serves)}
              />
            </div>
            <div className="mt-3 flex flex-col gap-2">
              <Link href={recipeLink(meal.recipe.id, meal.serves)} className={QUIET_BUTTON}>
                View recipe
              </Link>
              <button
                type="button"
                onClick={() => {
                  setEditing(null);
                  onRemove(at);
                }}
                className={`text-[var(--danger)]! ${QUIET_BUTTON}`}
              >
                Remove from plan
              </button>
            </div>
          </div>
        </Sheet>
      ) : null}
      {adding ? (
        <AddSheet
          recipes={recipes.filter(({ id }) => !meals.some(({ recipe }) => recipe.id === id))}
          onClose={() => setAdding(false)}
          onPick={(id) => {
            setAdding(false);
            onAdd(id);
          }}
        />
      ) : null}
    </>
  );
}

function AddSheet({
  recipes,
  onPick,
  onClose,
}: {
  recipes: Recipe[];
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const words = query.trim().toLowerCase().split(/\s+/);
  const found = recipes
    .filter(({ title }) => words.every((word) => title.toLowerCase().includes(word)))
    .sort((a, b) => a.title.localeCompare(b.title));
  return (
    <Sheet title="Add a recipe" onClose={onClose}>
      <div data-sheet-chrome className="shrink-0 px-5 pb-3">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          // Enter here mustn't submit the step behind.
          onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
          aria-label="Search your recipes"
          placeholder="Search your recipes"
          enterKeyHint="search"
          className={`min-h-12 w-full rounded-full bg-[var(--chip)] px-5 text-base placeholder:text-[var(--muted)] ${FOCUS}`}
        />
      </div>
      <ul data-sheet-scroll className="h-[60dvh] overflow-y-auto overscroll-contain px-3">
        {found.map((recipe) => (
          <li key={recipe.id}>
            <button
              type="button"
              onClick={() => onPick(recipe.id)}
              className={`flex min-h-16 w-full items-center gap-3 rounded-2xl px-2 py-2 text-left font-semibold ${FOCUS}`}
            >
              <Thumb recipe={recipe} className="size-12 rounded-xl" />
              <span className="line-clamp-2">{recipe.title}</span>
            </button>
          </li>
        ))}
        {found.length === 0 ? <li className="px-2 py-4 text-[var(--muted)]">No recipes found.</li> : null}
      </ul>
    </Sheet>
  );
}

export function ListStep({
  items,
  basket,
  portions,
  card,
  onToggle,
}: {
  items: PlanItem[];
  basket: Basket | null;
  portions: number;
  card: string | null;
  onToggle: (key: string, buy: boolean) => void;
}) {
  const lines = new Map(basket?.lines.map((line) => [line.key, line]));
  const estimated = basket?.lines.filter((line) => line.estimate) ?? [];
  const row = (item: PlanItem) => {
    const line = lines.get(item.key);
    const packs = line?.packs.map(({ pack, count }) => (count > 1 ? `${count} × ${pack.name}` : pack.name)).join(" + ");
    return (
      <li key={item.key}>
        <label className="flex min-h-14 cursor-pointer items-center gap-3 px-4 py-2">
          <input
            type="checkbox"
            checked={item.buy}
            onChange={(e) => onToggle(item.key, e.target.checked)}
            className="size-6 shrink-0 accent-[var(--accent)]"
          />
          <span className="min-w-0 flex-1">
            <span className={`block font-semibold ${item.buy ? "" : "text-[var(--muted)]"}`}>{withQuality(item.key, line?.standard)}</span>
            <span className="line-clamp-2 text-sm text-[var(--muted)]">
              {item.buy && packs && packs !== withQuality(item.key, line?.standard)
                ? packs
                : item.uses
                    .map(({ qty }) => qty)
                    .filter(Boolean)
                    .join(" + ")}
            </span>
          </span>
          <span className="shrink-0 text-right text-sm font-semibold tabular-nums">
            {!item.buy ? (
              <span className="font-medium text-[var(--muted)]">Got it</span>
            ) : line ? (
              `${line.estimate ? "about " : ""}${pounds(line.pence)}`
            ) : (
              <span className="text-[var(--danger)]">No price</span>
            )}
          </span>
        </label>
      </li>
    );
  };
  const shopping = items.filter((item) => !item.staple);
  const cupboard = items.filter((item) => item.staple);
  const listClass = `mt-3 divide-y divide-[var(--line)] overflow-hidden ${CARD}`;
  return (
    <div className="space-y-7">
      <section>
        <ul className={listClass}>{shopping.map(row)}</ul>
      </section>
      {cupboard.length ? (
        <section>
          <h2 className="text-xl font-medium" style={{ fontFamily: DISPLAY_FONT }}>
            Store cupboard
          </h2>
          <p className="text-sm text-[var(--muted)]">
            We’ve assumed you have these. Tick any you’ve run out of; they have no price.
          </p>
          <ul className={listClass}>{cupboard.map(row)}</ul>
        </section>
      ) : null}
      {basket ? (
        <section>
          <h2 className="text-xl font-medium" style={{ fontFamily: DISPLAY_FONT }}>
            About the cost
          </h2>
          <ul className="mt-2 space-y-1.5 text-sm text-[var(--muted)]">
            <li>{pounds(basket.pence / portions)} a portion, paying for whole packs.</li>
            {card && basket.cardPence < basket.pence ? (
              <li>
                {pounds(basket.cardPence)} with {card}.
              </li>
            ) : null}
            {estimated.length ? (
              <li>
                {pounds(estimated.reduce((sum, line) => sum + line.pence, 0))} is estimated: the{" "}
                {plural(estimated.length, "item")} marked “about”.
              </li>
            ) : null}
            {basket.lines.some((line) => line.unmet) ? (
              <li>
                No {[...new Set(basket.lines.flatMap(({ unmet }) => (unmet ? [QUALITY_WORD[unmet].toLowerCase()] : [])))].join(" or ")}{" "}
                price found for{" "}
                {basket.lines
                  .flatMap(({ key, unmet, standard }) =>
                    unmet ? [`${key.toLowerCase()}${standard ? ` (using ${QUALITY_WORD[standard].toLowerCase()})` : ""}`] : [],
                  )
                  .join(", ")}
                , so {basket.lines.filter(({ unmet }) => unmet).length === 1 ? "it’s" : "they’re"} priced as the nearest match.
              </li>
            ) : null}
            {basket.unpriced.length ? (
              <li className="font-semibold text-[var(--danger)]">
                Not counted, no price: {[...new Set(basket.unpriced.map(({ name }) => name))].join(", ")}.
              </li>
            ) : null}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

export function DoneScreen({
  meals,
  check,
  onCheck,
  onOpenList,
  onOpenCalendar,
  onChange,
  onNew,
}: {
  meals: PlannedMeal[];
  /** The price check: still to do, done with what was paid, or not offered. */
  check: { paid: number | null } | null;
  onCheck: () => void;
  onOpenList: () => void;
  onOpenCalendar: () => void;
  onChange: () => void;
  onNew: () => void;
}) {
  return (
    <div className="space-y-4">
      <div className="grid gap-2 lg:grid-cols-2">
        <button type="button" onClick={onOpenList} className={MAIN_BUTTON}>
          Open shopping list
        </button>
        <button type="button" onClick={onOpenCalendar} className={`min-h-13! text-base! ${QUIET_BUTTON}`}>
          Open calendar
        </button>
      </div>
      {check ? (
        <section aria-label="Check prices" className="rounded-3xl bg-[var(--plan-soft)] p-4">
          <h2 className="font-semibold">{check.paid === null ? "Been shopping?" : "Prices checked"}</h2>
          <p className="mt-0.5 text-sm">
            {check.paid === null
              ? "Fix any prices that were wrong and your next plan will be closer."
              : `You paid ${pounds(check.paid)}. Your next plan will use these prices.`}
          </p>
          <button type="button" onClick={onCheck} className={`mt-3 bg-[var(--card)]! ${QUIET_BUTTON}`}>
            {check.paid === null ? "Check prices" : "Change them"}
          </button>
        </section>
      ) : null}
      <ol className={`divide-y divide-[var(--line)] overflow-hidden ${CARD}`}>
        {meals.map(({ recipe, serves, dates }) => (
          <li key={recipe.id}>
            <Link href={recipeLink(recipe.id, serves)} className={`flex items-center gap-3 p-3 ${FOCUS} ring-inset`}>
              <Thumb recipe={recipe} className="size-14 rounded-xl" />
              <span className="min-w-0">
                <span className="block text-sm text-[var(--muted)]">
                  {dates.map((d) => formatDayHeading(d)).join(", ")}
                </span>
                <span className="line-clamp-2 font-semibold">{recipe.title}</span>
              </span>
            </Link>
          </li>
        ))}
      </ol>
      <div className="flex gap-2">
        <button type="button" onClick={onChange} className={`flex-1 ${QUIET_BUTTON}`}>
          Change this plan
        </button>
        <button type="button" onClick={onNew} className={`flex-1 ${QUIET_BUTTON}`}>
          Start a new plan
        </button>
      </div>
    </div>
  );
}

/** The running total, above the main button. */
export function CostLine({ basket, budgetPence }: { basket: Basket; budgetPence: number }) {
  const gap = budgetPence - basket.pence;
  const over = budgetStatus(basket.pence, budgetPence) === "over";
  const full = budgetPence ? Math.min(100, (basket.pence / budgetPence) * 100) : 100;
  return (
    <div aria-live="polite" className="mb-3">
      <p className="flex items-baseline justify-between gap-3">
        <span className="tabular-nums">
          <strong className="text-xl font-semibold">{pounds(basket.pence)}</strong>{" "}
          <span className="text-sm text-[var(--muted)]">of {pounds(budgetPence)}</span>
        </span>
        <span
          className={`text-sm font-semibold ${
            gap >= 0 ? "text-[var(--sage)]" : over ? "text-[var(--danger)]" : "text-[var(--accent-dark)]"
          }`}
        >
          {gap >= 0 ? `${pounds(gap)} left` : over ? `${pounds(-gap)} over budget` : `Slightly over, by ${pounds(-gap)}`}
        </span>
      </p>
      <div aria-hidden="true" className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[var(--chip)]">
        <div
          className={`h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none ${
            gap >= 0 ? "bg-[var(--sage)]" : over ? "bg-[var(--danger)]" : "bg-[var(--accent)]"
          }`}
          style={{ width: `${full}%` }}
        />
      </div>
    </div>
  );
}
