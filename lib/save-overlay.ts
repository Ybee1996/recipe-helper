"use client";

import { onlineFetch } from "@/lib/online-fetch";
import { recipeStore } from "@/lib/recipe-store";
import type { UserRecipeOverlay } from "@/lib/types";

export async function saveOverlay(
  recipeId: string,
  patch: UserRecipeOverlay,
): Promise<UserRecipeOverlay> {
  const res = await onlineFetch(`/api/user/${recipeId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(data?.error || "Could not save");
  }
  const overlay = (await res.json()) as UserRecipeOverlay;
  recipeStore.patch(recipeId, patch);
  return overlay;
}
