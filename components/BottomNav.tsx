"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { CalendarTrigger } from "@/components/CalendarOverlay";
import { useCalendar } from "@/components/CalendarProvider";
import { ShoppingListTrigger } from "@/components/ShoppingListOverlay";
import { useShoppingList } from "@/components/ShoppingListProvider";
import {
  AddIcon,
  RecipesIcon,
  TAB_TARGET_CLASS,
  TabBarItemBody,
} from "@/components/TabBarItem";
import { NAV_TABS, isNavActive } from "@/lib/nav";

const TAB_ICONS: Record<(typeof NAV_TABS)[number]["href"], React.ReactNode> = {
  "/": <RecipesIcon />,
  "/add": <AddIcon />,
};

function RouteTabBody({
  href,
  label,
  active,
}: {
  href: (typeof NAV_TABS)[number]["href"];
  label: string;
  active: boolean;
}) {
  const { pending } = useLinkStatus();
  return (
    <TabBarItemBody icon={TAB_ICONS[href]} label={label} active={active || pending} />
  );
}

/**
 * Phone tab bar: a floating, translucent capsule that sits just above the
 * home indicator (iOS 26 style). Every cell is at least 56px tall, and none of
 * it falls inside the bottom safe area, where iOS reserves taps for its
 * swipe-home gesture.
 */
export function BottomNav() {
  const pathname = usePathname();
  const { calendarOpen, closeCalendar } = useCalendar();
  const { listOpen, closeList } = useShoppingList();
  const sheetOpen = calendarOpen || listOpen;

  return (
    <nav
      aria-label="Main"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-[36] px-[max(1rem,env(safe-area-inset-left),env(safe-area-inset-right))] pb-[var(--tabbar-gap)] lg:hidden"
    >
      <div className="pointer-events-auto mx-auto flex h-[var(--tabbar-h)] max-w-md gap-1 rounded-full border border-[var(--line)]/70 bg-[var(--card)]/80 p-1 shadow-[0_10px_30px_rgba(28,23,20,0.14),0_1px_3px_rgba(28,23,20,0.08)] backdrop-blur-xl backdrop-saturate-150 [@media(prefers-reduced-transparency:reduce)]:bg-[var(--card)]">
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
    </nav>
  );
}
