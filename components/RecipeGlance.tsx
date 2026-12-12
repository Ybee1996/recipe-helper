"use client";

import { useState } from "react";
import { formatCookTime } from "@/lib/format-time";
import type { Nutrition } from "@/lib/types";
import { sourceHost } from "@/components/SourceRecipeLink";
import type { RecipePhoto } from "@/lib/recipe-photo";

// Phone-only pieces of the recipe header. Desktop keeps the chip row, the
// cook time / rating strip and the inline source icon.

export function RecipeEyebrow({
  category,
  highProtein,
  sourceUrl,
  className = "",
}: {
  category: string;
  highProtein: boolean;
  sourceUrl?: string | null;
  className?: string;
}) {
  return (
    <p
      className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-bold uppercase tracking-[0.12em] ${className}`.trim()}
    >
      <span className="text-[var(--accent-dark)]">{category}</span>
      {highProtein ? (
        <>
          <span aria-hidden="true" className="text-[var(--muted)]">
            ·
          </span>
          <span className="text-[var(--sage)]">High protein</span>
        </>
      ) : null}
      {sourceUrl ? (
        <>
          <span aria-hidden="true" className="text-[var(--muted)]">
            ·
          </span>
          <a
            href={sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`View original recipe on ${sourceHost(sourceUrl)}`}
            className="-my-3 inline-flex min-h-11 items-center gap-1 text-[0.8125rem] font-semibold normal-case tracking-normal text-[var(--muted)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            {sourceHost(sourceUrl)}
            <ExternalIcon />
          </a>
        </>
      ) : null}
    </p>
  );
}

function ExternalIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M10.5 2.5h3v3M6.75 9.25l6.5-6.5M11.5 8.5v4a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h4"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Fact({
  label,
  value,
  unit,
}: {
  label: string;
  value: string;
  unit?: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1 px-3.5 py-3">
      <dt className="text-[0.6875rem] font-bold uppercase tracking-[0.12em] text-[var(--muted)]">
        {label}
      </dt>
      <dd
        className="m-0 truncate text-xl font-medium leading-tight"
        style={{ fontFamily: "var(--font-display), Georgia, serif" }}
      >
        {value}
        {unit ? (
          <span
            className="ml-1 text-[0.8125rem] text-[var(--muted)]"
            style={{ fontFamily: "var(--font-sans), system-ui, sans-serif" }}
          >
            {unit}
          </span>
        ) : null}
      </dd>
    </div>
  );
}

export function RecipeFacts({
  cookTimeMin,
  nutrition,
  allergens,
  className = "",
}: {
  cookTimeMin: number | null;
  nutrition?: Nutrition;
  allergens: string[];
  className?: string;
}) {
  const time = formatCookTime(cookTimeMin);
  const facts: { label: string; value: string; unit?: string }[] = [];
  if (time) facts.push({ label: "Time", value: time });
  if (nutrition) {
    facts.push({ label: "Energy", value: String(nutrition.kcal), unit: "kcal" });
    facts.push({ label: "Protein", value: String(nutrition.protein_g), unit: "g" });
  }
  if (!facts.length && !allergens.length) return null;

  return (
    <div className={`flex flex-col gap-2.5 ${className}`.trim()}>
      {facts.length ? (
        <dl
          className="m-0 grid divide-x divide-[var(--line)] rounded-2xl border border-[var(--line)] bg-[var(--card)]"
          style={{ gridTemplateColumns: `repeat(${facts.length}, minmax(0, 1fr))` }}
        >
          {facts.map((fact) => (
            <Fact key={fact.label} {...fact} />
          ))}
        </dl>
      ) : null}
      {allergens.length ? (
        <p className="flex items-center gap-1.5 text-[0.8125rem] text-[var(--muted)]">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeWidth="1.4" />
            <path
              d="M8 7.2v3.6M8 5.2v.1"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </svg>
          Contains {allergens.join(", ")}
        </p>
      ) : null}
    </div>
  );
}

export function MobileHeroImage({
  photo,
  className = "",
}: {
  photo: RecipePhoto;
  className?: string;
}) {
  const [portrait, setPortrait] = useState(false);
  // Focused photos are whole, so they can fill a taller 4:3 frame around the
  // focus. Older photos are already a 16:9 crop: show them at 16:9 so the
  // chosen crop is not trimmed a second time.
  return (
    <div
      className={`${
        photo.focused ? "aspect-[4/3]" : "aspect-[16/9]"
      } overflow-hidden rounded-2xl bg-[var(--chip)] ${className}`.trim()}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={photo.src}
        alt=""
        style={{ objectPosition: photo.objectPosition }}
        className={`h-full w-full [image-orientation:none] ${
          !photo.focused && portrait ? "object-contain" : "object-cover"
        }`}
        onLoad={(e) => {
          const { naturalWidth, naturalHeight } = e.currentTarget;
          setPortrait(naturalHeight > naturalWidth);
        }}
      />
    </div>
  );
}

export function StartCookingButton({
  onClick,
  className = "",
}: {
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex h-13 w-full items-center justify-center gap-2.5 rounded-2xl bg-[var(--accent)] text-base font-bold text-white outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--paper)] ${className}`.trim()}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M7 4.5v15l12-7.5-12-7.5Z"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      </svg>
      Start cooking
    </button>
  );
}
