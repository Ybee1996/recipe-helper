"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useCalendar } from "@/components/CalendarProvider";
import { LoadProblem } from "@/components/LoadProblem";
import { DISPLAY_FONT, FOCUS, Icon, MAIN_BUTTON, pounds } from "@/components/PlanControls";
import {
  BudgetStep,
  CostLine,
  DinnersStep,
  DoneScreen,
  FoodStep,
  ListStep,
  PeopleStep,
  PricesCard,
  ShopCompare,
} from "@/components/PlanSteps";
import { PriceCheck, paidTotal } from "@/components/PriceCheck";
import { useShoppingList } from "@/components/ShoppingListProvider";
import { addDays, parseCalendarDate, toCalendarDate, todayDate } from "@/lib/calendar";
import { STEPS, canOpen, viewFor, type PlanView } from "@/lib/plan-steps";
import { listChanges } from "@/lib/plan-list";
import {
  buildPlan,
  eligibleRecipes,
  eveningsFor,
  mealsNeeded,
  mealsToAdd,
  packLabel,
  planBasket,
  planItems,
} from "@/lib/planner";
import { checksFrom, shoppedLines } from "@/lib/price-checks";
import { SHOPS, fetchPrices, saveChecks, shopPrices, updatePrices, type PriceSnapshot } from "@/lib/prices";
import {
  NEW_PLAN,
  PLAN_KEY,
  PLAN_LIST_SOURCE,
  choicesKey,
  dropFinished,
  isStale,
  parsePlan,
  type SavedPlan,
  type Shopped,
} from "@/lib/saved-plan";
import { withQuality } from "@/lib/standards";
import type { Recipe } from "@/lib/types";
import { useRecipes } from "@/lib/use-recipes";

/** Prices typed halfway through a shop survive a change to the plan. */
function carryOver(before: Shopped | null, next: Shopped): Shopped {
  if (!before || before.checked || before.shop !== next.shop) return next;
  const same = (a: Shopped["lines"][number], b: Shopped["lines"][number]) =>
    a.item === b.item && a.pack === b.pack && a.size === b.size && a.count === b.count;
  const out: Shopped = { ...next, usedCard: before.usedCard };
  next.lines.forEach((line, i) => {
    const at = before.lines.findIndex((old) => same(old, line));
    if (at < 0) return;
    if (before.paid[at] !== undefined) out.paid[i] = before.paid[at];
    if (before.swaps[at]) out.swaps[i] = before.swaps[at];
  });
  return out;
}

const newSeed = () => Math.floor(Math.random() * 2 ** 31);

const TITLES: Record<PlanView, { title: string; intro?: string }> = {
  people: { title: "Who’s eating?", intro: "Cook extra and the leftovers cover another evening." },
  budget: { title: "What’s your budget?", intro: "We start with Sainsbury’s prices. Compare the other shops once you have dinners." },
  food: { title: "What do you fancy?" },
  dinners: { title: "Your dinners", intro: "Swap anything you don’t fancy. Keep the ones you do." },
  list: { title: "What do you need?", intro: "Untick anything you’ve already got." },
  done: { title: "You’re all set", intro: "Your dinners are on the calendar and your shopping list is ready." },
  check: {
    title: "What did you pay?",
    intro: "Only change what was different. Anything you leave counts as right.",
  },
};

const order = (view: PlanView) => [...STEPS.map(({ id }) => id), "done", "check"].indexOf(view);

export function PlanScreen() {
  const { recipes } = useRecipes();
  if (!recipes) return <LoadProblem />;
  return (
    <Suspense fallback={null}>
      <Planner recipes={recipes} />
    </Suspense>
  );
}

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

  return { snapshot, error, progress, update, reload: async () => setSnapshot(await fetchPrices()) };
}

/**
 * Which step is showing. It lives in the address, so the phone's own Back
 * gesture and button move between steps.
 */
function useView(plan: SavedPlan, ready: boolean) {
  const asked = useSearchParams().get("step");
  const view = viewFor(asked, plan);
  const address = (next: PlanView) => `/plan?step=${next}`;

  useEffect(() => {
    // The bare address, or a step the plan hasn't reached: show where it is.
    if (ready && asked !== view && window.location.pathname === "/plan") {
      window.history.replaceState(null, "", address(view));
    }
  }, [ready, asked, view]);

  return {
    view,
    go: (next: PlanView) => {
      if (next !== view) window.history.pushState({ cameFrom: view }, "", address(next));
    },
    /** To an earlier step, without piling up history when it is the last page. */
    back: (to: PlanView) => {
      if ((window.history.state as { cameFrom?: string } | null)?.cameFrom === to) window.history.back();
      else window.history.replaceState(null, "", address(to));
    },
  };
}

function Planner({ recipes }: { recipes: Recipe[] }) {
  const [plan, setPlan] = useState<SavedPlan>(NEW_PLAN);
  const [loaded, setLoaded] = useState(false);
  const [badBudget, setBadBudget] = useState(false);
  const [badPrices, setBadPrices] = useState<ReadonlySet<number>>(new Set());
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ on: PlanView; text: string; undo?: SavedPlan["dinners"] } | null>(null);
  const prices = usePrices();
  const { entries, addToCalendar, removeEntry, openCalendar } = useCalendar();
  const { items: listed, addItems, removeItem, updateItemQtys, setChecked, removeByRecipe, openList } = useShoppingList();
  const today = todayDate();

  useEffect(() => {
    setPlan(dropFinished(parsePlan(localStorage.getItem(PLAN_KEY)), todayDate()));
    setLoaded(true);
  }, []);
  useEffect(() => {
    if (loaded) localStorage.setItem(PLAN_KEY, JSON.stringify(plan));
  }, [plan, loaded]);

  const { view, go, back } = useView(plan, loaded);
  const { rules, choices, shopped } = plan;
  const shop = SHOPS.find(({ id }) => id === plan.shop)!;
  const priced = useMemo(() => shopPrices(prices.snapshot, plan.shop, rules.standards), [prices.snapshot, plan.shop, rules.standards]);
  const start = plan.start && (plan.start > today || plan.upToDate) ? plan.start : today;

  const dinners = useMemo(
    () =>
      plan.dinners.flatMap(({ id, locked, serves }) => {
        const recipe = recipes.find((r) => r.id === id);
        return recipe ? [{ recipe, locked, serves }] : [];
      }),
    [plan.dinners, recipes],
  );
  const items = useMemo(() => planItems(dinners, choices), [dinners, choices]);
  const basket = useMemo(() => (priced ? planBasket(items, priced.prices) : null), [items, priced]);
  const allowed = useMemo(() => eligibleRecipes(recipes, rules), [recipes, rules]);
  const noTime = rules.maxMinutes ? allowed.filter((recipe) => !recipe.cookTimeMin).length : 0;
  const stale = isStale(plan);
  const canPlan = priced !== null && allowed.length > 0;

  /** The evenings each meal is eaten on: cooked on the first, leftovers after. */
  let evening = 0;
  const meals = dinners.map((dinner) => ({
    ...dinner,
    dates: Array.from({ length: eveningsFor(dinner.serves, rules.people) }, () =>
      toCalendarDate(addDays(parseCalendarDate(start), evening++)),
    ),
  }));

  // A new step starts at its top, with its heading read out.
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef<PlanView | null>(null);
  const forwards = shown.current === null || order(view) >= order(shown.current);
  useEffect(() => {
    if (!loaded) return;
    if (shown.current !== null && shown.current !== view) {
      window.scrollTo(0, 0);
      heading.current?.focus({ preventScroll: true });
      setBadBudget(false);
      setBadPrices(new Set());
    }
    shown.current = view;
  }, [view, loaded]);

  const change = (next: Partial<SavedPlan>) => {
    setNotice(null);
    setPlan((current) => ({ ...current, ...next, upToDate: false }));
  };
  const setRules = (next: Partial<SavedPlan["rules"]>) => change({ rules: { ...rules, ...next } });
  const changeDinner = (index: number, next: Partial<SavedPlan["dinners"][number]>) =>
    change({ dinners: asDinners(dinners).map((d, i) => (i === index ? { ...d, ...next } : d)) });
  const asDinners = (list: typeof dinners) =>
    list.map(({ recipe, locked, serves }) => ({ id: recipe.id, locked, serves }));

  /** Days since each dinner was last on the calendar, or 0 if it still is, other than by this plan. */
  const recent = () => {
    const days: Record<string, number> = {};
    for (const { recipeId, cookDate } of entries) {
      if (plan.saved?.some((night) => night.recipeId === recipeId && night.cookDate === cookDate)) continue;
      const ago = Math.round((+parseCalendarDate(today) - +parseCalendarDate(cookDate)) / 86_400_000);
      days[recipeId] = Math.min(days[recipeId] ?? Infinity, Math.max(0, ago));
    }
    return days;
  };

  function fill(slots: { id: string | null; serves: number }[], done?: string, avoid: string[] = []) {
    if (!priced) return;
    const before = asDinners(dinners);
    const next = buildPlan({
      recipes,
      rules,
      prices: priced.prices,
      choices,
      slots,
      avoid,
      recent: recent(),
      seed: newSeed(),
    });
    // Nothing else fits: leave the plan as it was rather than lose a dinner.
    if (avoid.length && next.length < slots.length) {
      setNotice({ on: "dinners", text: "No other recipe matches your choices." });
      return;
    }
    const locked = new Set(before.flatMap((dinner) => (dinner.locked ? [dinner.id] : [])));
    change({
      dinners: next.map(({ recipe, serves }) => ({ id: recipe.id, serves, locked: locked.has(recipe.id) })),
      madeFor: choicesKey(plan),
    });
    if (next.length < slots.length) {
      setNotice({ on: "dinners", text: `Only ${next.length} of ${slots.length} meals found. Not enough recipes match your choices.` });
    } else if (done) {
      setNotice({ on: "dinners", text: done, undo: before });
    }
  }

  /** Pick every dinner afresh, apart from the kept ones. */
  function pickDinners(done?: string) {
    const kept = dinners
      .filter(({ locked }) => locked)
      .map(({ recipe, serves }) => ({ id: recipe.id as string | null, serves }));
    const slots = Array.from({ length: mealsToAdd(rules, kept) }, () => ({
      id: null as string | null,
      serves: rules.serves,
    }));
    // Kept meals go back in the place they had, as far as it still exists.
    dinners.forEach(({ locked }, i) => {
      if (locked) slots.splice(i, 0, kept.shift()!);
    });
    fill(slots, done);
  }

  /** Changed choices take effect on the way to the dinners; kept ones stay. */
  function open(next: PlanView) {
    if ((next === "dinners" || next === "list") && stale && canPlan) {
      pickDinners("Picked again to match your choices.");
      go("dinners");
    } else {
      go(next);
    }
  }

  const asSlots = (emptyAt?: number) =>
    dinners.map(({ recipe, serves }, i) => ({ id: i === emptyAt ? null : recipe.id, serves }));

  function save() {
    if (!basket || !priced) return;
    const lines = new Map(basket.lines.map((line) => [line.key, line]));
    const wanted = items
        .filter((item) => item.buy)
        .map(({ key, uses }) => {
          const line = lines.get(key);
          return {
            name: withQuality(key, line?.standard),
            qty: line ? packLabel(line) : uses.length === 1 ? uses[0].qty : "",
            recipeId: PLAN_LIST_SOURCE,
            recipeTitle: "Meal plan",
          };
        });
    if (plan.saved) {
      // Someone may be halfway round the shop: leave alone what hasn't changed.
      const changes = listChanges(listed.filter((item) => item.recipeId === PLAN_LIST_SOURCE), wanted);
      for (const id of changes.remove) removeItem(id);
      updateItemQtys(changes.qtys);
      for (const id of changes.untick) setChecked(id, false);
      addItems(changes.add);
    } else {
      removeByRecipe(PLAN_LIST_SOURCE);
      addItems(wanted);
    }
    const nights = meals.flatMap(({ recipe, serves, dates }) =>
      dates.map((cookDate, i) => ({ recipe, cookDate, serves, leftovers: i > 0 })),
    );
    for (const old of plan.saved ?? []) {
      const entry = entries.find((e) => e.recipeId === old.recipeId && e.cookDate === old.cookDate);
      const night = nights.find((n) => n.recipe.id === old.recipeId && n.cookDate === old.cookDate);
      // Same dinner, same portions: nothing to change.
      if (night && night.serves === entry?.serves && night.leftovers === entry?.leftovers) continue;
      // Dinners already eaten stay on the calendar.
      if (entry && entry.cookDate >= today) removeEntry(entry.id);
    }
    const added = nights.filter(
      ({ recipe, cookDate }) =>
        plan.saved?.some((old) => old.recipeId === recipe.id && old.cookDate === cookDate) ||
        !entries.some((e) => e.recipeId === recipe.id && e.cookDate === cookDate),
    );
    for (const { recipe, cookDate, serves, leftovers } of nights) {
      addToCalendar({
        recipeId: recipe.id,
        cookDate,
        title: recipe.title,
        imageUrl: recipe.imageUrl,
        imageFocus: recipe.imageFocus,
        serves,
        leftovers,
      });
    }
    const bought = shoppedLines(basket, priced.online, priced.borrowed);
    setPlan((current) => ({
      ...current,
      start,
      saved: added.map(({ recipe, cookDate }) => ({ recipeId: recipe.id, cookDate })),
      upToDate: true,
      shopped: bought.length
        ? carryOver(current.shopped, { shop: current.shop, lines: bought, paid: {}, swaps: {}, usedCard: false, checked: false })
        : null,
    }));
    go("done");
  }

  async function savePrices(done: Shopped) {
    setSaving(true);
    setNotice(null);
    try {
      const checks = checksFrom(done.shop, done.lines, done.paid, done.usedCard, done.swaps);
      if (checks.length) {
        await saveChecks(checks);
        // Saved either way; prices catch up next time if this can't load.
        await prices.reload().catch(() => {});
      }
      setPlan((current) => ({ ...current, shopped: { ...done, checked: true } }));
      if (dinners.length && plan.upToDate) back("done");
      else back(dinners.length ? "dinners" : "people");
    } catch (error) {
      setNotice({ on: "check", text: error instanceof Error ? error.message : "Couldn’t save your prices." });
    } finally {
      setSaving(false);
    }
  }

  function startAgain() {
    // Forget what this plan saved, so the next one doesn't replace it.
    change({ shop: NEW_PLAN.shop, dinners: [], choices: {}, saved: null, start: null, madeFor: null });
    go("people");
  }

  if (!loaded) return null;

  const stepAt = STEPS.findIndex(({ id }) => id === view);
  const inSteps = stepAt >= 0;
  const needsPick = plan.dinners.length === 0 || stale;
  const changes = shopped ? new Set([...Object.keys(shopped.paid), ...Object.keys(shopped.swaps)]).size : 0;
  const waiting = prices.progress !== null;

  /** The one main action of each screen. */
  const action: { label: string; run: () => void; disabled?: boolean } | null = (() => {
    switch (view) {
      case "people":
        return { label: "Next: your budget", run: () => go("budget") };
      case "budget":
        return {
          label: "Next: what you fancy",
          run: () => (badBudget ? document.getElementById("plan-budget")?.focus() : go("food")),
        };
      case "food":
        if (!priced) {
          return waiting
            ? { label: `Getting prices, ${Math.round(prices.progress! * 100)}%`, run: () => {}, disabled: true }
            : { label: "Get prices", run: () => void prices.update(), disabled: !prices.snapshot && !prices.error };
        }
        return {
          label: needsPick ? (plan.dinners.length ? "Pick dinners again" : "Find my dinners") : "Next: your dinners",
          disabled: !canPlan,
          run: () => {
            if (plan.dinners.length === 0) pickDinners();
            open("dinners");
          },
        };
      case "dinners":
        return { label: "Next: what you need", run: () => go("list"), disabled: dinners.length === 0 };
      case "list":
        return plan.upToDate
          ? { label: "Done", run: () => go("done") }
          : {
              label: plan.saved ? "Update list and calendar" : "Add to list and calendar",
              run: save,
              disabled: !basket,
            };
      case "check":
        return {
          label: saving ? "Saving…" : changes ? `Save ${changes} change${changes === 1 ? "" : "s"}` : "All prices were right",
          run: () => void savePrices(shopped!),
          disabled: saving || badPrices.size > 0,
        };
      case "done":
        return null;
    }
  })();

  const backTo: PlanView | null =
    view === "check" ? viewFor(null, plan) : stepAt > 0 ? STEPS[stepAt - 1].id : null;
  const roundButton = `grid size-12 place-items-center rounded-full ${FOCUS}`;

  return (
    <form
      noValidate
      data-full-flow={view === "done" ? undefined : ""}
      onSubmit={(e) => {
        e.preventDefault();
        if (action && !action.disabled) action.run();
      }}
      className={view === "done" ? "" : "flex min-h-dvh flex-col max-lg:pb-24"}
    >
      {view !== "done" ? (
        <header className="sticky top-0 z-20 mt-[calc(env(safe-area-inset-top)*-1)] border-b border-[var(--line)]/70 bg-[var(--paper)]/95 pt-[env(safe-area-inset-top)] backdrop-blur-xl [@media(prefers-reduced-transparency:reduce)]:bg-[var(--paper)]">
          <div className="mx-auto max-w-2xl px-2">
            <div className="grid grid-cols-[3rem_1fr_3rem] items-center pt-1">
              {backTo ? (
                <button type="button" aria-label="Back" onClick={() => back(backTo)} className={roundButton}>
                  <Icon name="back" size={24} />
                </button>
              ) : (
                <span />
              )}
              <p className="text-center font-semibold">
                {inSteps ? (
                  <>
                    Plan dinners <span className="sr-only">, step {stepAt + 1} of {STEPS.length}</span>
                  </>
                ) : (
                  "Check prices"
                )}
              </p>
              <Link href="/" aria-label="Close. Your plan is kept on this device" className={roundButton}>
                <Icon name="close" size={22} />
              </Link>
            </div>
            {inSteps ? (
              <nav aria-label="Steps" className="px-2 pb-1">
                <ol className="grid grid-cols-5 gap-1.5">
                  {STEPS.map(({ id, label }, i) => (
                    <li key={id}>
                      <button
                        type="button"
                        aria-current={id === view ? "step" : undefined}
                        disabled={!canOpen(id, plan)}
                        onClick={() => open(id)}
                        className={`flex min-h-11 w-full flex-col items-stretch justify-center gap-1.5 rounded-lg text-xs disabled:cursor-default ${FOCUS} ${
                          id === view ? "font-bold text-[var(--ink)]" : "font-semibold text-[var(--muted)]"
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`h-1 rounded-full ${i <= stepAt ? "bg-[var(--accent)]" : "bg-[var(--line)]"}`}
                        />
                        {label}
                      </button>
                    </li>
                  ))}
                </ol>
              </nav>
            ) : null}
          </div>
        </header>
      ) : null}

      <div
        key={view}
        className="step-in mx-auto w-full max-w-2xl flex-1 px-4 pb-8 pt-6"
        style={{ "--step-from": forwards ? "2rem" : "-2rem" } as React.CSSProperties}
      >
        <h1
          ref={heading}
          tabIndex={-1}
          className="text-3xl font-medium tracking-tight outline-none"
          style={{ fontFamily: DISPLAY_FONT }}
        >
          {TITLES[view].title}
        </h1>
        {TITLES[view].intro ? <p className="mt-1 text-[var(--muted)]">{TITLES[view].intro}</p> : null}
        <div className="mt-5">
          {(view === "dinners" || view === "list") && dinners.length ? (
            <ShopCompare
              items={items}
              snapshot={prices.snapshot}
              standards={rules.standards}
              shop={plan.shop}
              onShop={(id) => change({ shop: id })}
            />
          ) : null}
          {view === "people" ? (
            <>
              {shopped && !shopped.checked ? (
                <button
                  type="button"
                  onClick={() => go("check")}
                  className={`mb-4 flex min-h-14 w-full items-center justify-between gap-3 rounded-3xl bg-[var(--plan-soft)] px-4 py-3 text-left font-semibold ${FOCUS}`}
                >
                  Check last shop’s prices first
                  <span aria-hidden="true">›</span>
                </button>
              ) : null}
              <PeopleStep
                rules={rules}
                start={start}
                meals={mealsToAdd(rules, [])}
                onPeople={(people) =>
                  change({
                    rules: { ...rules, people, serves: Math.max(people, rules.serves) },
                    // No meal already planned should leave someone without.
                    dinners: plan.dinners.map((d) => ({ ...d, serves: Math.max(people, d.serves) })),
                  })
                }
                onServes={(serves) =>
                  change({
                    rules: { ...rules, serves },
                    // Meals still at the usual size follow it.
                    dinners: plan.dinners.map((d) => (d.serves === rules.serves ? { ...d, serves } : d)),
                  })
                }
                onNights={(nights) => setRules({ nights })}
                onStart={(date) => change({ start: date })}
              />
            </>
          ) : view === "budget" ? (
            <BudgetStep
              budgetPence={rules.budgetPence}
              badBudget={badBudget}
              onBudget={(pence) => {
                setBadBudget(pence === null);
                if (pence !== null) setRules({ budgetPence: pence });
              }}
            >
              <PricesCard {...prices} onUpdate={() => void prices.update()} onForgot={prices.reload} />
            </BudgetStep>
          ) : view === "food" ? (
            <div className="space-y-7">
              <FoodStep rules={rules} matches={allowed.length} noTime={noTime} onRules={setRules} />
              {!priced ? <PricesCard {...prices} onUpdate={() => void prices.update()} onForgot={prices.reload} /> : null}
            </div>
          ) : view === "dinners" ? (
            <DinnersStep
              meals={meals}
              people={rules.people}
              nights={rules.nights}
              stale={stale}
              canPlan={canPlan}
              recipes={recipes}
              extra={dinners.length - mealsNeeded(rules, dinners)}
              onTrim={() => {
                const before = asDinners(dinners);
                change({ dinners: before.slice(0, mealsNeeded(rules, dinners)) });
                setNotice({ on: "dinners", text: "Removed the extra dinners.", undo: before });
              }}
              onReplan={() => pickDinners("Picked again.")}
              onFill={() =>
                fill([
                  ...asSlots(),
                  ...Array.from({ length: mealsToAdd(rules, dinners) }, () => ({ id: null, serves: rules.serves })),
                ])
              }
              onShuffle={() => pickDinners("Swapped.")}
              onSwap={(i) => fill(asSlots(i), `Swapped ${dinners[i].recipe.title}.`, [dinners[i].recipe.id])}
              onLock={(i) => changeDinner(i, { locked: !dinners[i].locked })}
              onServes={(i, serves) => changeDinner(i, { serves })}
              onRemove={(i) => {
                const before = asDinners(dinners);
                change({ dinners: before.filter((_, j) => j !== i) });
                setNotice({ on: "dinners", text: `Removed ${dinners[i].recipe.title}.`, undo: before });
              }}
              onAdd={(id) => change({ dinners: [...asDinners(dinners), { id, locked: true, serves: rules.serves }] })}
            />
          ) : view === "list" ? (
            <ListStep
              items={items}
              basket={basket}
              portions={dinners.reduce((sum, { serves }) => sum + serves, 0)}
              card={shop.card}
              onToggle={(key, buy) => change({ choices: { ...choices, [key]: buy } })}
            />
          ) : view === "check" && shopped ? (
            <PriceCheck
              shopped={shopped}
              onChange={(next) => setPlan((current) => ({ ...current, shopped: next }))}
              bad={badPrices}
              setBad={setBadPrices}
            />
          ) : view === "done" ? (
            <DoneScreen
              meals={meals}
              check={shopped && { paid: shopped.checked ? paidTotal(shopped) : null }}
              onCheck={() => go("check")}
              onOpenList={openList}
              onOpenCalendar={openCalendar}
              onChange={() => go("dinners")}
              onNew={startAgain}
            />
          ) : null}
        </div>
      </div>

      {action ? (
        <div className="inset-x-0 bottom-0 z-20 border-t border-[var(--line)]/70 bg-[var(--card)]/95 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-xl max-lg:fixed lg:sticky [@media(prefers-reduced-transparency:reduce)]:bg-[var(--card)]">
          <div className="mx-auto max-w-2xl px-4">
            {notice?.on === view ? (
              <div
                role="status"
                className="mb-3 flex min-h-12 items-center justify-between gap-3 rounded-2xl bg-[var(--ink)] py-1 pl-4 pr-2 text-sm font-semibold text-[var(--paper)]"
              >
                <span className="line-clamp-2">{notice.text}</span>
                {notice.undo ? (
                  <button
                    type="button"
                    onClick={() => change({ dinners: notice.undo! })}
                    className={`min-h-11 shrink-0 rounded-full px-3 text-[var(--accent-soft)] underline ${FOCUS}`}
                  >
                    Undo
                  </button>
                ) : null}
              </div>
            ) : null}
            {(view === "dinners" || view === "list") && basket && dinners.length ? (
              <CostLine basket={basket} budgetPence={rules.budgetPence} />
            ) : null}
            {view === "check" && shopped ? (
              <p aria-live="polite" className="mb-3 flex items-baseline justify-between gap-3">
                <span className="text-sm text-[var(--muted)]">You paid</span>
                <strong className="text-xl font-semibold tabular-nums">{pounds(paidTotal(shopped))}</strong>
              </p>
            ) : null}
            <button type="submit" disabled={action.disabled} className={MAIN_BUTTON}>
              {action.label}
            </button>
          </div>
        </div>
      ) : null}
    </form>
  );
}
