"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useCalendar } from "@/components/CalendarProvider";
import { useCategories } from "@/components/CategoriesProvider";
import { LoadProblem } from "@/components/LoadProblem";
import { useShoppingList } from "@/components/ShoppingListProvider";
import { Spinner } from "@/components/Spinner";
import {
  addDays,
  formatDayHeading,
  parseCalendarDate,
  toCalendarDate,
  todayDate,
} from "@/lib/calendar";
import {
  budgetStatus,
  buildPlan,
  eligibleRecipes,
  eveningsFor,
  mealsToAdd,
  packLabel,
  planBasket,
  planItems,
} from "@/lib/planner";
import { SHOPS, fetchPrices, updatePrices, type PriceSnapshot } from "@/lib/prices";
import {
  MAX_NIGHTS,
  MAX_PEOPLE,
  MAX_SERVES,
  NEW_PLAN,
  PLAN_KEY,
  parsePlan,
  type SavedPlan,
} from "@/lib/saved-plan";
import { PROTEIN_FILTERS, proteinLabel, type DietaryFilter, type Recipe } from "@/lib/types";
import { useRecipes } from "@/lib/use-recipes";

const DISPLAY_FONT = "var(--font-display), Georgia, serif";
/** Marks this plan's shopping list items, so saving again replaces them. */
const LIST_SOURCE = "meal-plan";
const OLD_PRICES_DAYS = 8;

const DIETS: { id: DietaryFilter; label: string }[] = [
  { id: "high_protein", label: "High protein" },
  { id: "dairy_free", label: "Dairy free" },
  { id: "gluten_free", label: "Gluten free" },
  { id: "nut_free", label: "Nut free" },
];

const FOCUS =
  "outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-1";
const FIELD = `min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 text-base ${FOCUS}`;
const CARD = "rounded-2xl border border-[var(--line)] bg-[var(--card)] p-4";
const MAIN_BUTTON = `min-h-12 rounded-full bg-[var(--accent)] px-5 text-sm font-semibold text-white disabled:opacity-50 ${FOCUS}`;
const QUIET_BUTTON = `min-h-11 rounded-full border border-[var(--line)] px-4 text-sm font-semibold text-[var(--ink)] disabled:opacity-50 ${FOCUS}`;

const pounds = (pence: number) => `£${(pence / 100).toFixed(2)}`;
const newSeed = () => Math.floor(Math.random() * 2 ** 31);
const range = (to: number) => Array.from({ length: to }, (_, i) => i + 1);

export function PlanScreen() {
  const { recipes } = useRecipes();
  if (!recipes) return <LoadProblem />;
  return <Planner recipes={recipes} />;
}

function Chips<T extends string>({
  legend,
  options,
  chosen,
  onChange,
}: {
  legend: string;
  options: { id: T; label: string }[];
  chosen: readonly T[];
  onChange: (next: T[]) => void;
}) {
  return (
    <fieldset className="mt-4">
      <legend className="text-sm font-semibold">{legend}</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {options.map(({ id, label }) => {
          const on = chosen.includes(id);
          return (
            <button
              key={id}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? chosen.filter((other) => other !== id) : [...chosen, id])}
              className={`min-h-11 rounded-full px-4 text-sm font-semibold ${FOCUS} ${
                on ? "bg-[var(--ink)] text-[var(--paper)]" : "bg-[var(--chip)] text-[var(--muted)]"
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Loads prices, and says how old they are. */
function usePrices() {
  const [snapshot, setSnapshot] = useState<PriceSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchPrices().then(
      (next) => !cancelled && setSnapshot(next),
      (err: Error) => !cancelled && setError(err.message),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  async function update() {
    setError(null);
    setProgress(0);
    try {
      const unread = await updatePrices((done, total) => setProgress(done / total));
      setSnapshot(await fetchPrices());
      if (unread > 0) {
        setError(`${unread} price page${unread === 1 ? "" : "s"} couldn’t be read, so some prices are older or estimated.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t update prices.");
    } finally {
      setProgress(null);
    }
  }

  return { snapshot, error, progress, update };
}

function Planner({ recipes }: { recipes: Recipe[] }) {
  const [plan, setPlan] = useState<SavedPlan>(NEW_PLAN);
  const [loaded, setLoaded] = useState(false);
  const [budgetText, setBudgetText] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const { snapshot, error, progress, update } = usePrices();
  const { entries, addToCalendar, removeEntry } = useCalendar();
  const { addItems, removeByRecipe, openList } = useShoppingList();
  const { categories } = useCategories();

  useEffect(() => {
    const saved = parsePlan(localStorage.getItem(PLAN_KEY));
    setPlan(saved);
    setBudgetText(String(saved.rules.budgetPence / 100));
    setLoaded(true);
  }, []);
  useEffect(() => {
    if (loaded) localStorage.setItem(PLAN_KEY, JSON.stringify(plan));
  }, [plan, loaded]);

  const { rules, choices } = plan;
  const shop = SHOPS.find(({ id }) => id === plan.shop)!;
  const prices = snapshot?.shops?.[shop.prices] ?? null;
  const today = todayDate();
  const start = plan.start && plan.start > today ? plan.start : today;

  const dinners = useMemo(
    () =>
      plan.dinners.flatMap(({ id, locked, serves }) => {
        const recipe = recipes.find((r) => r.id === id);
        return recipe ? [{ recipe, locked, serves }] : [];
      }),
    [plan.dinners, recipes],
  );
  const items = useMemo(
    () => planItems(dinners, choices),
    [dinners, choices],
  );
  const basket = useMemo(() => (prices ? planBasket(items, prices) : null), [items, prices]);
  const allowed = useMemo(() => eligibleRecipes(recipes, rules), [recipes, rules]);
  const noTime = rules.maxMinutes ? allowed.filter((recipe) => !recipe.cookTimeMin).length : 0;

  const change = (next: Partial<SavedPlan>) => {
    setMessage(null);
    setPlan((current) => ({ ...current, ...next, upToDate: false }));
  };
  const setRules = (next: Partial<SavedPlan["rules"]>) => change({ rules: { ...rules, ...next } });

  /** Dinners cooked in the last two weeks or already planned, other than by this plan. */
  const recent = () => {
    const from = toCalendarDate(addDays(new Date(), -14));
    return entries
      .filter(
        ({ recipeId, cookDate }) =>
          cookDate >= from &&
          !plan.saved?.some((night) => night.recipeId === recipeId && night.cookDate === cookDate),
      )
      .map(({ recipeId }) => recipeId);
  };

  function fill(slots: { id: string | null; serves: number }[], avoid: string[] = []) {
    if (!prices) return;
    const next = buildPlan({
      recipes,
      rules,
      prices,
      choices,
      slots,
      avoid,
      recent: recent(),
      seed: newSeed(),
    });
    const locked = new Set(plan.dinners.flatMap((dinner) => (dinner.locked ? [dinner.id] : [])));
    change({ dinners: next.map(({ recipe, serves }) => ({ id: recipe.id, serves, locked: locked.has(recipe.id) })) });
    if (next.length < slots.length) {
      setMessage(
        `Only ${next.length} of ${slots.length} meals found: not enough recipes match these choices.`,
      );
    }
  }

  function makePlan() {
    const kept = dinners
      .filter(({ locked }) => locked)
      .map(({ recipe, serves }) => ({ id: recipe.id as string | null, serves }));
    const slots = Array.from({ length: mealsToAdd(rules, kept) }, () => ({
      id: null as string | null,
      serves: rules.serves,
    }));
    // Locked meals go back in the place they had, as far as it still exists.
    dinners.forEach(({ locked }, i) => {
      if (locked) slots.splice(i, 0, kept.shift()!);
    });
    fill(slots);
  }

  function swap(index: number) {
    fill(
      dinners.map(({ recipe, serves }, i) => ({ id: i === index ? null : recipe.id, serves })),
      [dinners[index].recipe.id],
    );
  }

  const withoutDinner = (index: number) => dinners.filter((_, i) => i !== index);
  const asDinners = (list: typeof dinners) => list.map(({ recipe, locked, serves }) => ({ id: recipe.id, locked, serves }));
  /** The evenings each meal is eaten on: cooked on the first, leftovers after. */
  let evenings = 0;
  const datesFor = dinners.map(({ serves }) =>
    Array.from({ length: eveningsFor(serves, rules.people) }, () =>
      toCalendarDate(addDays(parseCalendarDate(start), evenings++)),
    ),
  );
  const meals = mealsToAdd(rules, []);
  const servesOptions = range(MAX_SERVES).filter((n) => n >= rules.people);
  const servesLabel = (n: number) => {
    const nights = eveningsFor(n, rules.people);
    return nights > 1 ? `${n} (${nights} evenings)` : String(n);
  };

  function save() {
    if (!basket) return;
    removeByRecipe(LIST_SOURCE);
    const lines = new Map(basket.lines.map((line) => [line.key, line]));
    addItems(
      items
        .filter((item) => item.buy)
        .map(({ key, uses }) => {
          const line = lines.get(key);
          return {
            name: key,
            qty: line ? packLabel(line) : uses.length === 1 ? uses[0].qty : "",
            recipeId: LIST_SOURCE,
            recipeTitle: "Meal plan",
          };
        }),
    );
    const nights = dinners.flatMap(({ recipe }, i) => datesFor[i].map((cookDate) => ({ recipe, cookDate })));
    for (const old of plan.saved ?? []) {
      if (nights.some((n) => n.recipe.id === old.recipeId && n.cookDate === old.cookDate)) continue;
      const entry = entries.find((e) => e.recipeId === old.recipeId && e.cookDate === old.cookDate);
      // Dinners already eaten stay on the calendar.
      if (entry && entry.cookDate >= today) removeEntry(entry.id);
    }
    const added = nights.filter(
      ({ recipe, cookDate }) =>
        plan.saved?.some((old) => old.recipeId === recipe.id && old.cookDate === cookDate) ||
        !entries.some((e) => e.recipeId === recipe.id && e.cookDate === cookDate),
    );
    for (const { recipe, cookDate } of nights) {
      addToCalendar({
        recipeId: recipe.id,
        cookDate,
        title: recipe.title,
        imageUrl: recipe.imageUrl,
        imageFocus: recipe.imageFocus,
      });
    }
    setPlan((current) => ({
      ...current,
      start,
      saved: added.map(({ recipe, cookDate }) => ({ recipeId: recipe.id, cookDate })),
      upToDate: true,
    }));
    setMessage("Added to your shopping list and calendar.");
  }

  function startAgain() {
    // Forget what this plan saved, so the next one doesn't replace it.
    change({ dinners: [], choices: {}, saved: null, start: null });
  }

  if (!loaded) return null;

  const ageDays = snapshot?.updated ? (Date.now() - +new Date(snapshot.updated)) / 86_400_000 : 0;

  return (
    <div className="px-4 pb-8 pt-6 lg:mx-auto lg:max-w-3xl lg:px-10 lg:pt-10">
      <h1 className="text-3xl font-medium tracking-tight" style={{ fontFamily: DISPLAY_FONT }}>
        Plan dinners
      </h1>

      <section aria-label="Your choices" className={`mt-5 ${CARD}`}>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm font-semibold">
            Shop
            <select
              value={plan.shop}
              onChange={(e) => change({ shop: e.target.value as SavedPlan["shop"] })}
              className={`mt-1 ${FIELD}`}
            >
              {SHOPS.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-semibold">
            Dinner budget (£)
            <input
              type="text"
              inputMode="decimal"
              value={budgetText}
              onChange={(e) => {
                setBudgetText(e.target.value);
                const value = Number(e.target.value.replace("£", ""));
                if (e.target.value.trim() && value > 0 && value <= 1000) {
                  setRules({ budgetPence: Math.round(value * 100) });
                }
              }}
              onBlur={() => setBudgetText(String(rules.budgetPence / 100))}
              className={`mt-1 ${FIELD}`}
            />
          </label>
          <label className="text-sm font-semibold">
            People eating
            <select
              value={rules.people}
              onChange={(e) => {
                const people = Number(e.target.value);
                change({
                  rules: { ...rules, people, serves: Math.max(people, rules.serves) },
                  // No meal already planned should leave someone without.
                  dinners: plan.dinners.map((d) => ({ ...d, serves: Math.max(people, d.serves) })),
                });
              }}
              className={`mt-1 ${FIELD}`}
            >
              {range(MAX_PEOPLE).map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <label className="text-sm font-semibold">
            Each meal serves
            <select
              value={rules.serves}
              onChange={(e) => setRules({ serves: Number(e.target.value) })}
              className={`mt-1 ${FIELD}`}
            >
              {servesOptions.map((n) => (
                <option key={n} value={n}>
                  {servesLabel(n)}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-semibold">
            Evenings to cover
            <select
              value={rules.nights}
              onChange={(e) => setRules({ nights: Number(e.target.value) })}
              className={`mt-1 ${FIELD}`}
            >
              {range(MAX_NIGHTS).map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <label className="text-sm font-semibold">
            Cooking time
            <select
              value={rules.maxMinutes ?? ""}
              onChange={(e) => setRules({ maxMinutes: Number(e.target.value) || null })}
              className={`mt-1 ${FIELD}`}
            >
              <option value="">Any</option>
              {[20, 30, 45, 60].map((n) => (
                <option key={n} value={n}>
                  Up to {n} min
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-semibold">
            First evening
            <input
              type="date"
              value={start}
              min={today}
              onChange={(e) => change({ start: e.target.value || null })}
              className={`mt-1 ${FIELD}`}
            />
          </label>
        </div>
        <Chips
          legend="Only these (none picked means anything)"
          options={[
            ...PROTEIN_FILTERS.filter((id) => id !== "dessert").map((id) => ({
              id: id as string,
              label: proteinLabel(id),
            })),
            ...categories.map(({ id, label }) => ({ id, label })),
          ]}
          chosen={rules.proteins}
          onChange={(proteins) => setRules({ proteins })}
        />
        <Chips
          legend="Diet"
          options={DIETS}
          chosen={rules.dietary}
          onChange={(dietary) => setRules({ dietary })}
        />
        <p className="mt-4 text-sm font-semibold">
          {meals} meal{meals === 1 ? "" : "s"} to cook, covering {meals * eveningsFor(rules.serves, rules.people)}{" "}
          evening{meals * eveningsFor(rules.serves, rules.people) === 1 ? "" : "s"}.
        </p>
        <p className="mt-1 text-sm text-[var(--muted)]">
          {allowed.length} recipe{allowed.length === 1 ? " matches" : "s match"}.
          {noTime > 0 ? ` ${noTime} of them ${noTime === 1 ? "has" : "have"} no cooking time set.` : ""}
        </p>
        <button
          type="button"
          disabled={!prices || allowed.length === 0}
          onClick={makePlan}
          className={`mt-3 w-full ${MAIN_BUTTON}`}
        >
          {dinners.length ? "Plan again, keeping locked dinners" : "Make a plan"}
        </button>
      </section>

      <section aria-label="Prices" className="mt-3 text-sm text-[var(--muted)]">
        {progress !== null ? (
          <p role="status" className="flex items-center gap-2">
            <Spinner size={16} /> Reading prices, {Math.round(progress * 100)}%. This takes a couple of minutes; keep
            this page open.
          </p>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <p>
              {!snapshot
                ? error
                  ? "No prices loaded."
                  : "Loading prices…"
                : snapshot.updated
                  ? `Online prices from ${formatDayHeading(toCalendarDate(new Date(snapshot.updated)))}.${
                      ageDays > OLD_PRICES_DAYS ? " They’re getting old." : ""
                    }`
                  : "No prices yet. Get them once to start planning."}
              {shop.id === "lidl" ? " Lidl doesn’t put its prices online, so these are Aldi’s." : ""}
            </p>
            <button type="button" onClick={() => void update()} className={`shrink-0 ${QUIET_BUTTON}`}>
              {prices ? "Update prices" : "Get prices"}
            </button>
          </div>
        )}
        {error ? (
          <p role="alert" className="mt-2 text-[var(--danger)]">
            {error}
          </p>
        ) : null}
      </section>

      {message ? (
        <p role="status" className="mt-4 rounded-xl bg-[var(--plan-soft)] px-4 py-3 text-sm font-semibold">
          {message}{" "}
          {plan.upToDate ? (
            <button type="button" onClick={openList} className={`min-h-11 rounded underline ${FOCUS}`}>
              Open list
            </button>
          ) : null}
        </p>
      ) : null}

      {dinners.length > 0 && basket ? (
        <>
          <Cost basket={basket} budgetPence={rules.budgetPence} portions={dinners.reduce((sum, { serves }) => sum + serves, 0)} card={shop.card} />

          <section aria-labelledby="plan-dinners" className="mt-6">
            <h2 id="plan-dinners" className="text-xl font-medium" style={{ fontFamily: DISPLAY_FONT }}>
              Dinners
            </h2>
            <ol className="mt-3 space-y-2">
              {dinners.map(({ recipe, locked, serves }, i) => (
                <li key={recipe.id} className={CARD}>
                  <p className="text-xs font-semibold text-[var(--muted)]">
                    {formatDayHeading(datesFor[i][0])}
                    {recipe.cookTimeMin ? ` · ${recipe.cookTimeMin} min` : ""}
                  </p>
                  <Link href={`/recipe/${recipe.id}`} className={`mt-1 block rounded font-semibold ${FOCUS}`}>
                    {recipe.title}
                  </Link>
                  {datesFor[i].length > 1 ? (
                    <p className="mt-1 text-sm text-[var(--muted)]">
                      Leftovers {datesFor[i].slice(1).map(formatDayHeading).join(", ")}
                    </p>
                  ) : null}
                  <label className="mt-2 flex items-center gap-2 text-sm font-semibold">
                    Serves
                    <select
                      aria-label={`${recipe.title} serves`}
                      value={serves}
                      onChange={(e) =>
                        change({
                          dinners: asDinners(dinners).map((d, j) =>
                            j === i ? { ...d, serves: Number(e.target.value) } : d,
                          ),
                        })
                      }
                      className={`${FIELD} w-auto!`}
                    >
                      {range(MAX_SERVES)
                        .filter((n) => n >= rules.people || n === serves)
                        .map((n) => (
                          <option key={n} value={n}>
                            {servesLabel(n)}
                          </option>
                        ))}
                    </select>
                  </label>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      aria-pressed={locked}
                      aria-label={`Lock ${recipe.title}`}
                      onClick={() =>
                        change({
                          dinners: asDinners(dinners).map((d, j) => (j === i ? { ...d, locked: !locked } : d)),
                        })
                      }
                      className={`${QUIET_BUTTON} ${locked ? "bg-[var(--plan-soft)]" : ""}`}
                    >
                      {locked ? "Locked" : "Lock"}
                    </button>
                    <button
                      type="button"
                      disabled={locked}
                      aria-label={`Swap ${recipe.title}`}
                      onClick={() => swap(i)}
                      className={QUIET_BUTTON}
                    >
                      Swap
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${recipe.title}`}
                      onClick={() => change({ dinners: asDinners(withoutDinner(i)) })}
                      className={QUIET_BUTTON}
                    >
                      Remove
                    </button>
                  </div>
                </li>
              ))}
            </ol>
            {dinners.length < MAX_NIGHTS ? (
              <select
                aria-label="Add a recipe yourself"
                value=""
                onChange={(e) =>
                  change({ dinners: [...asDinners(dinners), { id: e.target.value, locked: true, serves: rules.serves }] })
                }
                className={`mt-2 ${FIELD}`}
              >
                <option value="">Add a recipe yourself…</option>
                {recipes
                  .filter(({ id }) => !dinners.some(({ recipe }) => recipe.id === id))
                  .sort((a, b) => a.title.localeCompare(b.title))
                  .map(({ id, title }) => (
                    <option key={id} value={id}>
                      {title}
                    </option>
                  ))}
              </select>
            ) : null}
          </section>

          <BuyList
            items={items}
            basket={basket}
            onToggle={(key, buy) => change({ choices: { ...choices, [key]: buy } })}
          />

          <div className="mt-5 flex flex-col gap-2">
            <button type="button" disabled={plan.upToDate} onClick={save} className={MAIN_BUTTON}>
              {plan.upToDate
                ? "Added to list and calendar"
                : plan.saved
                  ? "Update list and calendar"
                  : "Add to list and calendar"}
            </button>
            <button type="button" onClick={startAgain} className={QUIET_BUTTON}>
              Start a new plan
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}

function Cost({
  basket,
  budgetPence,
  portions,
  card,
}: {
  basket: ReturnType<typeof planBasket>;
  budgetPence: number;
  portions: number;
  card: string | null;
}) {
  const status = budgetStatus(basket.pence, budgetPence);
  const gap = pounds(Math.abs(budgetPence - basket.pence));
  const estimated = basket.lines.filter((line) => line.estimate);
  const estimatedPence = estimated.reduce((sum, line) => sum + line.pence, 0);
  return (
    <section aria-label="Cost" aria-live="polite" className={`mt-6 ${CARD}`}>
      <p className="text-3xl font-semibold tabular-nums">
        {pounds(basket.pence)}
        <span className="ml-2 text-base font-medium text-[var(--muted)]">of {pounds(budgetPence)}</span>
      </p>
      <p
        className={`mt-1 text-sm font-semibold ${
          status === "within"
            ? "text-[var(--sage)]"
            : status === "over"
              ? "text-[var(--danger)]"
              : "text-[var(--accent-dark)]"
        }`}
      >
        {status === "within" ? `${gap} left` : status === "over" ? `${gap} over budget` : `Slightly over, by ${gap}`}
      </p>
      <ul className="mt-2 space-y-1 text-sm text-[var(--muted)]">
        <li>{pounds(basket.pence / portions)} a portion, paying for whole packs.</li>
        {card && basket.cardPence < basket.pence ? (
          <li>
            {pounds(basket.cardPence)} with {card}.
          </li>
        ) : null}
        {estimated.length ? (
          <li>
            {pounds(estimatedPence)} of this is estimated ({estimated.length} item{estimated.length === 1 ? "" : "s"},
            marked “about”).
          </li>
        ) : null}
        {basket.unpriced.length ? (
          <li className="font-semibold text-[var(--danger)]">
            Not counted, no price: {[...new Set(basket.unpriced.map(({ name }) => name))].join(", ")}.
          </li>
        ) : null}
      </ul>
    </section>
  );
}

function BuyList({
  items,
  basket,
  onToggle,
}: {
  items: ReturnType<typeof planItems>;
  basket: ReturnType<typeof planBasket>;
  onToggle: (key: string, buy: boolean) => void;
}) {
  const lines = new Map(basket.lines.map((line) => [line.key, line]));
  const row = (item: (typeof items)[number]) => {
    const line = lines.get(item.key);
    const packs = line?.packs.map(({ pack, count }) => (count > 1 ? `${count} × ${pack.name}` : pack.name)).join(" + ");
    return (
      <li key={item.key}>
        <label className="flex min-h-12 cursor-pointer items-center gap-3 py-2">
          <input
            type="checkbox"
            checked={item.buy}
            onChange={(e) => onToggle(item.key, e.target.checked)}
            className="size-5 shrink-0 accent-[var(--accent)]"
          />
          <span className="min-w-0 flex-1">
            <span className={`block font-semibold ${item.buy ? "" : "text-[var(--muted)]"}`}>{item.key}</span>
            <span className="block truncate text-xs text-[var(--muted)]">
              {item.buy && packs && packs !== item.key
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
  return (
    <section aria-labelledby="plan-buy" className="mt-6">
      <h2 id="plan-buy" className="text-xl font-medium" style={{ fontFamily: DISPLAY_FONT }}>
        What do you need to buy?
      </h2>
      <p className="mt-1 text-sm text-[var(--muted)]">Untick anything you’ve already got.</p>
      <ul className={`mt-3 divide-y divide-[var(--line)] py-1! ${CARD}`}>{shopping.map(row)}</ul>
      {cupboard.length ? (
        <>
          <h3 className="mt-5 font-semibold">Store cupboard</h3>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Taken as already in. Tick anything you’ve run out of; it goes on the list without a price.
          </p>
          <ul className={`mt-3 divide-y divide-[var(--line)] py-1! ${CARD}`}>{cupboard.map(row)}</ul>
        </>
      ) : null}
    </section>
  );
}
