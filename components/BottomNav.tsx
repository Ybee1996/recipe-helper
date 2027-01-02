"use client";

import Link, { useLinkStatus } from "next/link";
import { CalendarTrigger } from "@/components/CalendarOverlay";
import { useCalendar } from "@/components/CalendarProvider";
import { ShoppingListTrigger } from "@/components/ShoppingListOverlay";
import { useShoppingList } from "@/components/ShoppingListProvider";
import {
  AddIcon,
  PlanIcon,
  RecipesIcon,
  TAB_TARGET_CLASS,
  TabBarItemBody,
} from "@/components/TabBarItem";
import { NAV_TABS, isNavActive } from "@/lib/nav";
import { usePagePath } from "@/lib/use-page-path";
import {
  useMinimizeOnScroll,
  useTextEntryActive,
} from "@/lib/use-tab-bar-visibility";

type TabHref = (typeof NAV_TABS)[number]["href"];

const TAB_ICONS: Record<TabHref, React.ReactNode> = {
  "/": <RecipesIcon />,
  "/plan": <PlanIcon />,
  "/add": <AddIcon />,
};

/** Translucent "glass" surface shared by the full bar and its minimized form. */
const GLASS =
  "border border-[var(--line)]/70 bg-[var(--card)]/80 shadow-[0_10px_30px_rgba(28,23,20,0.14),0_1px_3px_rgba(28,23,20,0.08)] backdrop-blur-xl backdrop-saturate-150 [@media(prefers-reduced-transparency:reduce)]:bg-[var(--card)]";

/** iOS-like ease-out; reduced motion keeps the fade but drops the movement. */
const MOTION =
  "transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:translate-y-0 motion-reduce:scale-100";

function RouteTabBody({
  href,
  label,
  active,
}: {
  href: TabHref;
  label: string;
  active: boolean;
}) {
  const { pending } = useLinkStatus();
  return (
    <TabBarItemBody icon={TAB_ICONS[href]} label={label} active={active || pending} />
  );
}

/**
 * Phone tab bar, following the iOS 26 tab bar:
 * - Floats above the home indicator, never inside the bottom safe area,
 *   where iOS reserves taps for its swipe-home gesture.
 * - Minimizes to a small button showing the current tab while the person
 *   scrolls down; expands on scroll up, at the top, on tap, or on a new page.
 * - Hides while typing (the keyboard would cover it in a native app).
 * - Stays fully shown while the calendar or shopping sheet is open.
 */
export function BottomNav() {
  const pathname = usePagePath();
  const { calendarOpen, closeCalendar } = useCalendar();
  const { listOpen, closeList } = useShoppingList();
  const sheetOpen = calendarOpen || listOpen;

  const typing = useTextEntryActive();
  const [scrolledAway, setScrolledAway] = useMinimizeOnScroll(!sheetOpen, pathname);
  const hidden = typing;
  const minimized = !hidden && !sheetOpen && scrolledAway;

  const current = NAV_TABS.find((tab) => isNavActive(pathname, tab.href)) ?? NAV_TABS[0];

  return (
    <nav
      aria-label="Main"
      data-tab-bar
      className="pointer-events-none fixed inset-x-0 bottom-0 z-[36] px-[max(1rem,env(safe-area-inset-left),env(safe-area-inset-right))] pb-[var(--tabbar-gap)] lg:hidden"
    >
      <div className="relative mx-auto h-[var(--tabbar-h)] max-w-md">
        <div
          inert={hidden || minimized}
          aria-hidden={hidden || minimized ? true : undefined}
          className={`absolute inset-0 flex origin-bottom-left gap-1 rounded-full p-1 ${GLASS} ${MOTION} ${
            hidden
              ? "pointer-events-none translate-y-[150%] opacity-0"
              : minimized
                ? "pointer-events-none scale-[0.85] opacity-0"
                : "pointer-events-auto opacity-100"
          }`}
        >
          {NAV_TABS.map((tab) => {
            const active = isNavActive(pathname, tab.href);
            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={active ? "page" : undefined}
                // A tab tap means "take me there": dismiss any open sheet too,
                // even when the route itself doesn't change.
                onClick={() => {
                  closeCalendar();
                  closeList();
                }}
                className={`${TAB_TARGET_CLASS} focus-visible:ring-[var(--accent)]`}
              >
                <RouteTabBody
                  href={tab.href}
                  label={tab.label}
                  active={active && !sheetOpen}
                />
              </Link>
            );
          })}
          <CalendarTrigger variant="tab" />
          <ShoppingListTrigger variant="tab" />
        </div>

        {/* Minimized form: the current tab, at the leading corner. Tap to expand. */}
        <button
          type="button"
          inert={!minimized}
          aria-hidden={minimized ? undefined : true}
          aria-label={`${current.label}. Show all tabs`}
          onClick={() => setScrolledAway(false)}
          className={`absolute bottom-1 left-0 grid size-14 place-items-center rounded-full text-[var(--accent)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${GLASS} ${MOTION} ${
            minimized
              ? "pointer-events-auto scale-100 opacity-100"
              : "pointer-events-none scale-75 opacity-0"
          }`}
        >
          {TAB_ICONS[current.href]}
        </button>
      </div>
    </nav>
  );
}
