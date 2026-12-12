"use client";

function CardStar() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9L12 3.5Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function StarRating({
  value,
  onChange,
  variant = "default",
}: {
  value: number | null;
  onChange: (rating: number) => void;
  /** "card": full-width row with the score on the label line (phone "Your take" card). */
  variant?: "default" | "card";
}) {
  const rating = value ?? 0;

  if (variant === "card") {
    return (
      <div>
        <div className="flex items-baseline justify-between">
          <p className="text-[0.8125rem] font-semibold text-[var(--muted)]">Rating</p>
          <p
            className={`text-[0.8125rem] font-bold ${
              rating ? "text-[var(--accent-dark)]" : "text-[var(--muted)]"
            }`}
          >
            {rating ? `${rating}/10` : "Not rated"}
          </p>
        </div>
        <div
          className="-mx-1 mt-0.5 grid grid-cols-10"
          role="radiogroup"
          aria-label="Rating out of 10"
        >
          {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={n === rating ? "true" : "false"}
              aria-label={`${n} out of 10`}
              onClick={() => onChange(n)}
              className={`flex h-11 items-center justify-center rounded-full outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                n <= rating ? "text-[var(--accent)]" : "text-[#d9ccb6]"
              }`}
            >
              <CardStar />
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
        Your rating
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <div
          className="grid w-[min(100%,17.5rem)] grid-cols-10 sm:w-[20rem]"
          role="radiogroup"
          aria-label="Rating out of 10"
        >
          {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => {
            const filled = n <= rating;
            return (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={n === rating ? "true" : "false"}
                aria-label={`${n} out of 10`}
                onClick={() => onChange(n)}
                className={`flex aspect-square items-center justify-center rounded-full text-[1.1rem] leading-none outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[var(--accent)] sm:text-[1.25rem] lg:hover:text-[var(--accent)] ${
                  filled ? "text-[var(--accent)]" : "text-[var(--line)]"
                }`}
              >
                ★
              </button>
            );
          })}
        </div>
        <p className="text-xs font-semibold text-[var(--muted)]">
          {rating ? (
            `${rating}/10`
          ) : (
            <>
              <span className="lg:hidden">Tap a star</span>
              <span className="hidden lg:inline">Click a star</span>
            </>
          )}
        </p>
      </div>
    </div>
  );
}
