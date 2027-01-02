import type { ReactNode } from "react";

/** Size of the icons in the phone tab bar (px). */
export const TAB_ICON_SIZE = 26;

/** The tappable cell: fills its share of the bar so the whole cell is a target. */
export const TAB_TARGET_CLASS =
  "flex h-full min-w-0 flex-1 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-inset";

type Tone = "accent" | "plan";

const TONE_TEXT: Record<Tone, string> = {
  accent: "text-[var(--accent)]",
  plan: "text-[var(--plan)]",
};

const TONE_BG: Record<Tone, string> = {
  accent: "bg-[var(--accent)]",
  plan: "bg-[var(--plan)]",
};

/** Icon over label, with a selected "lens" pill, as in the iOS tab bar. */
export function TabBarItemBody({
  icon,
  label,
  active,
  tone = "accent",
  badge,
}: {
  icon: ReactNode;
  label: string;
  active: boolean;
  tone?: Tone;
  badge?: number | string;
}) {
  return (
    <span
      className={`flex w-full flex-col items-center justify-center gap-1 rounded-full transition-colors duration-200 ${
        active ? `bg-[var(--chip)] ${TONE_TEXT[tone]}` : "text-[var(--muted)]"
      }`}
    >
      <span className="relative grid h-[26px] place-items-center">
        {icon}
        {badge != null && badge !== 0 && badge !== "" ? (
          <span
            aria-hidden="true"
            className={`absolute -top-1 left-[calc(50%+0.45rem)] grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-[0.6875rem] font-bold leading-none text-white ring-2 ring-[var(--card)] ${TONE_BG[tone]}`}
          >
            {badge}
          </span>
        ) : null}
      </span>
      <span className="max-w-full truncate px-1 text-[0.6875rem] font-semibold leading-none tracking-wide">
        {label}
      </span>
    </span>
  );
}

export function RecipesIcon({ size = TAB_ICON_SIZE }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M8 4.1C6.65 3.15 4.75 2.75 2.4 2.9v9.3c2.35-.15 4.25.25 5.6 1.2 1.35-.95 3.25-1.35 5.6-1.2V2.9c-2.35-.15-4.25.25-5.6 1.2Z"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      <path d="M8 4.1v9.3" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}

export function AddIcon({ size = TAB_ICON_SIZE }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6.1" stroke="currentColor" strokeWidth="1.3" />
      <path
        d="M8 5.3v5.4M5.3 8h5.4"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function PlanIcon({ size = TAB_ICON_SIZE }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2.6" y="2.4" width="10.8" height="11.2" rx="2" stroke="currentColor" strokeWidth="1.3" />
      <path
        d="M9.9 5.9a1.7 1.7 0 0 0-3.2.8v2.1c0 .7-.3 1.2-.8 1.6h4.3M5.9 8.1h2.7"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
