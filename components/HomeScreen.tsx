"use client";

import { LoadProblem } from "@/components/LoadProblem";
import { RecipeSearch } from "@/components/RecipeSearch";
import { useRecipes } from "@/lib/use-recipes";

export function HomeScreen() {
  const { recipes } = useRecipes();
  // Mounted only once there are recipes: it restores the scroll position.
  if (recipes) return <RecipeSearch recipes={recipes} />;
  return <LoadProblem />;
}
