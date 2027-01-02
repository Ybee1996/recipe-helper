import { CALENDAR_QUEUE_KEY } from "./calendar";
import { clearLocalDb } from "./local-db";
import { countQueued } from "./op-queue";
import { PLAN_KEY } from "./saved-plan";
import { clearPhotos } from "./photo-cache";
import { RECIPE_QUEUE_KEY } from "./recipe-queue";
import { SHOPPING_QUEUE_KEY, clearShoppingList } from "./shopping-list";

/** Changes made on this phone that the server doesn't have yet. */
export function unsentChanges(): number {
  return [SHOPPING_QUEUE_KEY, CALENDAR_QUEUE_KEY, RECIPE_QUEUE_KEY]
    .map(countQueued)
    .reduce((a, b) => a + b);
}

/** Sign out and remove the household's data from this device. */
export async function signOut(): Promise<void> {
  const res = await fetch("/api/auth/logout", { method: "POST" });
  if (!res.ok) throw new Error("Could not sign out");
  clearShoppingList();
  localStorage.removeItem(CALENDAR_QUEUE_KEY);
  localStorage.removeItem(RECIPE_QUEUE_KEY);
  localStorage.removeItem(PLAN_KEY);
  await Promise.all([clearLocalDb(), clearPhotos()]);
}
