import type { ShoppingItem } from "./shopping-list";

type Wanted = { name: string; qty: string };

/** "2×500g+1kg" → 2000; "3 bulbs" → 3; null when it isn't an amount. */
function amount(label: string): { total: number; weight: boolean } | null {
  let total = 0;
  let weight = false;
  for (const part of label.split("+")) {
    const match = part.trim().match(/^(?:(\d+)×)?(\d+(?:\.\d+)?)(kg|g)?(?: \D*)?$/);
    if (!match) return null;
    weight ||= Boolean(match[3]);
    total += Number(match[1] ?? 1) * Number(match[2]) * (match[3] === "kg" ? 1000 : 1);
  }
  return { total, weight };
}

/** Whether what was already picked up is enough for the new amount. */
function enough(had: string, need: string): boolean {
  const [a, b] = [amount(had), amount(need)];
  return a !== null && b !== null && a.weight === b.weight && a.total >= b.total;
}

/**
 * What to change so the list matches an updated plan. Things already ticked
 * off stay ticked, unless the new plan needs more of them.
 */
export function listChanges<T extends Wanted>(current: readonly ShoppingItem[], wanted: readonly T[]) {
  const left = new Map(current.map((item) => [item.name.trim().toLowerCase(), item]));
  const add: T[] = [];
  const qtys: { id: string; qty: string }[] = [];
  const untick: string[] = [];
  const matched = new Set<string>();
  for (const want of wanted) {
    const name = want.name.trim().toLowerCase();
    const have = left.get(name);
    if (!have) {
      add.push(want);
      continue;
    }
    left.delete(name);
    matched.add(have.id);
    if (have.qty === want.qty) continue;
    qtys.push({ id: have.id, qty: want.qty });
    if (have.checked && !enough(have.qty, want.qty)) untick.push(have.id);
  }
  // Includes second copies of a name, which the map only held one of.
  const remove = current.filter(({ id }) => !matched.has(id)).map(({ id }) => id);
  return { add, qtys, untick, remove };
}
