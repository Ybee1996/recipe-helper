"use client";

import { useEffect, useState } from "react";
import Loading from "@/app/(app)/loading";
import { AddRecipeForm } from "@/components/AddRecipeForm";
import { HomeScreen } from "@/components/HomeScreen";
import { PlanScreen } from "@/components/PlanScreen";
import { RecipeScreen } from "@/components/RecipeScreen";
import { OFFLINE_SHELL_ATTR } from "@/lib/use-page-path";

/** Shows the screen for the address in the address bar. */
export function OfflineShell() {
  const [path, setPath] = useState<string | null>(null);
  useEffect(() => setPath(window.location.pathname), []);

  if (path === null) {
    return (
      <div {...{ [OFFLINE_SHELL_ATTR]: "" }}>
        <Loading />
      </div>
    );
  }
  const recipe = /^\/recipe\/([^/]+)\/?$/.exec(path);
  if (recipe) return <RecipeScreen id={decodeURIComponent(recipe[1])} />;
  if (path === "/add") return <AddRecipeForm />;
  if (path === "/plan") return <PlanScreen />;
  return <HomeScreen />;
}
