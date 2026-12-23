"use client";

import { useEffect, useState } from "react";
import Loading from "@/app/(app)/loading";
import { recipeStore } from "@/lib/recipe-store";

/** Shown while there is nothing to show: a spinner, then what went wrong. */
export function LoadProblem() {
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    void recipeStore.refresh().then((result) => {
      if (cancelled || result === "ok") return;
      if (result === "signed-out") {
        const from = window.location.pathname + window.location.search;
        window.location.assign(`/login?from=${encodeURIComponent(from)}`);
        return;
      }
      setFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  if (!failed) return <Loading />;
  return (
    <div className="px-6 pt-20 text-center" role="alert">
      <h1
        className="text-2xl font-medium"
        style={{ fontFamily: "var(--font-display), Georgia, serif" }}
      >
        Can’t load your recipes
      </h1>
      <p className="mt-2 text-[var(--muted)]">
        This isn’t saved on this device yet. Connect to the internet and try again.
      </p>
      <button
        type="button"
        onClick={() => setAttempt((n) => n + 1)}
        className="mt-4 min-h-11 rounded-full bg-[var(--accent)] px-5 text-sm font-semibold text-white outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2"
      >
        Try again
      </button>
    </div>
  );
}
