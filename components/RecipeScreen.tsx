"use client";

import { useEffect, useState } from "react";
import NotFound from "@/app/not-found";
import { LoadProblem } from "@/components/LoadProblem";
import { RecipeDetail } from "@/components/RecipeDetail";
import { recipeStore } from "@/lib/recipe-store";
import { useRecipes } from "@/lib/use-recipes";

export function RecipeScreen({ id }: { id: string }) {
  const { recipes } = useRecipes();
  const recipe = recipes?.find((r) => r.id === id);
  const missing = recipes !== null && !recipe;
  /** The id the server has confirmed it doesn't have. */
  const [goneId, setGoneId] = useState<string | null>(null);

  // The saved copy may predate this recipe, so ask before saying it's gone.
  useEffect(() => {
    if (!missing) return;
    let cancelled = false;
    void recipeStore.refresh().then((result) => {
      if (!cancelled && result === "ok") setGoneId(id);
    });
    return () => {
      cancelled = true;
    };
  }, [missing, id]);

  if (recipe) return <RecipeDetail recipe={recipe} />;
  if (missing && goneId === id) return <NotFound />;
  return <LoadProblem />;
}
