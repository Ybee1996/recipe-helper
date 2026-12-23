/**
 * Compare HelloFresh recipes against hand-checked transcriptions of the
 * original printed cards (data/hf-cards/*.json) and work out what the first,
 * automated PDF reading got wrong or left out.
 *
 * The scans are card backs, so they carry no dish title: recipes are matched
 * to cards on their ingredient names and method text instead.
 */
import type { Ingredient, Recipe, Step } from "./types";

export interface HfCard {
  /** Stable key, e.g. "pork-07" (protein + page in the scanned PDF). */
  key: string;
  pdf: { file: string; page: number };
  protein: string;
  /** Printed title, from the card front scanned before this back, when there is one. */
  title?: string | null;
  dishGuess: string;
  ingredients: Ingredient[];
  pantry: Ingredient[];
  /**
   * Highlighted "Custom Recipe" extras (e.g. bacon lardons, king prawns) that
   * only come with a paid add-on. Kept only on recipes that already list them.
   */
  addOns?: Ingredient[];
  steps: Step[];
}

export type CardFields = Pick<Recipe, "ingredients" | "pantry" | "steps">;

const UNICODE_FRACTIONS: Record<string, string> = {
  "½": "1/2",
  "¼": "1/4",
  "¾": "3/4",
  "⅓": "1/3",
  "⅔": "2/3",
};

/** Lowercase words with punctuation, sub-step letters and dash styles removed. */
export function words(text: string): string[] {
  let t = text.toLowerCase();
  for (const [ch, ascii] of Object.entries(UNICODE_FRACTIONS)) {
    t = t.replace(new RegExp(`(\\d)${ch}`, "g"), `$1 ${ascii}`).replaceAll(ch, ascii);
  }
  return t
    .replace(/[‘’]/g, "'")
    .replace(/(^|\s)[a-h]\)(?=\s|$)/g, " ")
    .replace(/(\d)\s*[-–—]\s*(\d)/g, "$1-$2")
    .replace(/[–—]/g, " ")
    .replace(/[^a-z0-9/'\-\s]/g, " ")
    .replace(/(^|\s)[-']+|[-']+(?=\s|$)/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function stem(word: string): string {
  if (word.length > 4 && word.endsWith("es") && !word.endsWith("ses")) {
    return word.slice(0, -1);
  }
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) {
    return word.slice(0, -1);
  }
  return word;
}

function ingredientTokens(list: Ingredient[]): Set<string> {
  const out = new Set<string>();
  for (const item of list) for (const w of words(item.name)) out.add(stem(w));
  return out;
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size && !b.size) return 1;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter += 1;
  return inter / (a.size + b.size - inter);
}

function bag(list: string[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const w of list) out.set(w, (out.get(w) ?? 0) + 1);
  return out;
}

/** Share of `part`'s words that also appear in `whole` (multiset). */
function containment(part: string[], whole: string[]): number {
  if (!part.length) return 0;
  const w = bag(whole);
  let hit = 0;
  for (const word of part) {
    const n = w.get(word) ?? 0;
    if (n > 0) {
      hit += 1;
      w.set(word, n - 1);
    }
  }
  return hit / part.length;
}

function methodWords(steps: Step[]): string[] {
  return steps.flatMap((s) => words(`${s.title} ${s.text}`));
}

/**
 * How likely a recipe was read from this card, 0..1. Ingredient names weigh
 * half; the other half is how much of the recipe's method text the card
 * contains (a recipe with missing text is still mostly contained).
 */
export function matchScore(recipe: CardFields, card: CardFields): number {
  const ing = jaccard(
    ingredientTokens([...recipe.ingredients, ...recipe.pantry]),
    ingredientTokens([...card.ingredients, ...card.pantry]),
  );
  const rw = methodWords(recipe.steps);
  const cw = methodWords(card.steps);
  const method = Math.min(containment(rw, cw), containment(cw, rw) + 0.25);
  return 0.5 * ing + 0.5 * Math.min(1, method);
}

export const MIN_MATCH_SCORE = 0.7;
const SAME_CARD_SCORE = 0.97;
const MIN_MARGIN = 0.08;
const SIBLING_PRINTING_SCORE = 0.9;
const MIN_SIBLING_MARGIN = 0.01;

export type MatchResult =
  | { kind: "matched"; card: HfCard; score: number; runnerUp?: { card: HfCard; score: number } }
  | { kind: "ambiguous"; candidates: { card: HfCard; score: number }[] }
  | { kind: "none"; best?: { card: HfCard; score: number } };

/**
 * Best card for a recipe. A clear winner must score MIN_MATCH_SCORE and beat
 * the next different card by MIN_MARGIN (or, for another printing of the same
 * dish, by MIN_SIBLING_MARGIN); a card scanned twice counts once.
 */
export function matchCard(recipe: CardFields, cards: HfCard[]): MatchResult {
  const scored = cards
    .map((card) => ({ card, score: matchScore(recipe, card) }))
    .sort((a, b) => b.score - a.score);
  const best = scored[0];
  if (!best || best.score < MIN_MATCH_SCORE) return { kind: "none", best };
  const rival = scored
    .slice(1)
    .find((c) => matchScore(c.card, best.card) < SAME_CARD_SCORE);
  // Two printings of the same dish differ in a few words; the closer one wins.
  const margin =
    rival && matchScore(rival.card, best.card) >= SIBLING_PRINTING_SCORE
      ? MIN_SIBLING_MARGIN
      : MIN_MARGIN;
  if (rival && best.score - rival.score < margin) {
    return { kind: "ambiguous", candidates: [best, rival] };
  }
  return { kind: "matched", card: best.card, score: best.score, runnerUp: rival };
}

export type WordDiff = { op: "same" | "add" | "drop"; text: string }[];

/** Word-level diff from `before` to `after`, grouped into runs. */
export function diffWords(before: string, after: string): WordDiff {
  const a = before.split(/\s+/).filter(Boolean);
  const b = after.split(/\s+/).filter(Boolean);
  const key = (w: string) => words(w).join(" ");
  const ka = a.map(key);
  const kb = b.map(key);
  const dp: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      dp[i][j] =
        ka[i] === kb[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out: WordDiff = [];
  const push = (op: WordDiff[number]["op"], text: string) => {
    const last = out[out.length - 1];
    if (last && last.op === op) last.text += ` ${text}`;
    else out.push({ op, text });
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && ka[i] === kb[j]) {
      push("same", b[j]);
      i += 1;
      j += 1;
    } else if (j < b.length && (i >= a.length || dp[i][j + 1] >= dp[i + 1][j])) {
      push("add", b[j]);
      j += 1;
    } else {
      push("drop", a[i]);
      i += 1;
    }
  }
  // Runs that only differ in punctuation, letters a)/b) or dashes are noise.
  return out.filter((part) => part.op === "same" || words(part.text).length > 0);
}

export interface StepChange {
  n: number;
  title: string;
  /** Words on the card that the stored step lacks. */
  missingWords: number;
  /** Words in the stored step that are not on the card. */
  extraWords: number;
  diff: WordDiff;
}

export interface IngredientChange {
  kind: "missing" | "extra" | "changed";
  before?: Ingredient;
  after?: Ingredient;
}

export interface RecipeReview {
  stepChanges: StepChange[];
  /** Steps differ only in layout: sub-step letters, dashes, fractions. */
  layoutOnly: boolean;
  ingredientChanges: IngredientChange[];
}

function stepText(step: Step | undefined): string {
  return step ? `${step.title} :: ${step.text}` : "";
}

function ingredientKey(item: Ingredient): string {
  return [...words(item.name)].map(stem).join(" ");
}

function qtyKey(item: Ingredient): string {
  return [item.qty2, item.qty3 ?? "", item.qty4 ?? ""]
    .map((q) => words(q).join(""))
    .join("|");
}

function compareIngredients(
  before: Ingredient[],
  after: Ingredient[],
): IngredientChange[] {
  const changes: IngredientChange[] = [];
  const remaining = [...before];
  for (const item of after) {
    const idx = remaining.findIndex((r) => ingredientKey(r) === ingredientKey(item));
    if (idx === -1) {
      changes.push({ kind: "missing", after: item });
      continue;
    }
    const [prev] = remaining.splice(idx, 1);
    if (qtyKey(prev) !== qtyKey(item) || prev.name !== item.name) {
      changes.push({ kind: "changed", before: prev, after: item });
    }
  }
  for (const item of remaining) changes.push({ kind: "extra", before: item });
  return changes;
}

export function reviewRecipe(recipe: CardFields, card: CardFields): RecipeReview {
  const stepChanges: StepChange[] = [];
  let layoutOnly = true;
  const count = Math.max(recipe.steps.length, card.steps.length);
  for (let i = 0; i < count; i += 1) {
    const before = recipe.steps[i];
    const after = card.steps[i];
    if (
      before &&
      after &&
      before.title === after.title &&
      before.text === after.text
    ) {
      continue;
    }
    const diff = diffWords(stepText(before), stepText(after));
    const missingWords = diff
      .filter((d) => d.op === "add")
      .reduce((n, d) => n + words(d.text).length, 0);
    const extraWords = diff
      .filter((d) => d.op === "drop")
      .reduce((n, d) => n + words(d.text).length, 0);
    if (missingWords || extraWords) layoutOnly = false;
    stepChanges.push({
      n: i + 1,
      title: after?.title ?? before?.title ?? "",
      missingWords,
      extraWords,
      diff,
    });
  }
  const ingredientChanges = [
    ...compareIngredients(recipe.ingredients, card.ingredients),
    ...compareIngredients(recipe.pantry, card.pantry),
  ];
  return { stepChanges, layoutOnly, ingredientChanges };
}

export function reviewIsClean(review: RecipeReview): boolean {
  return !review.stepChanges.length && !review.ingredientChanges.length;
}

/**
 * The card's ingredients, pantry items and steps in the shape recipes store.
 * Pass the stored recipe to keep any Custom Recipe add-on it already lists.
 */
export function cardFields(card: HfCard, stored?: CardFields): CardFields {
  const plain = ({ name, qty2, qty3, qty4 }: Ingredient): Ingredient => ({
    name,
    qty2,
    qty3,
    qty4,
  });
  const storedKeys = new Set((stored?.ingredients ?? []).map(ingredientKey));
  const keptAddOns = (card.addOns ?? []).filter((a) => storedKeys.has(ingredientKey(a)));
  return {
    ingredients: [...card.ingredients, ...keptAddOns].map(plain),
    pantry: card.pantry.map((item) => ({ ...plain(item), pantry: true })),
    steps: card.steps.map((s, i) => ({ n: i + 1, title: s.title, text: s.text })),
  };
}

function contentKey(field: keyof CardFields, value: unknown): string {
  const list = Array.isArray(value) ? value : [];
  if (field === "steps") {
    return JSON.stringify(
      list.map((s: Partial<Step>) => [String(s.title ?? "").trim(), String(s.text ?? "").trim()]),
    );
  }
  return JSON.stringify(
    list.map((i: Partial<Ingredient>) =>
      [i.name, i.qty2, i.qty3, i.qty4].map((v) => String(v ?? "").trim()),
    ),
  );
}

/**
 * Whether an in-app edit of a field holds the same content as the stored
 * recipe. The app's edit form saves ingredients, pantry and steps whenever
 * any field is saved, so an unchanged copy is common and safe to clear.
 */
export function editIsCopy(
  field: keyof CardFields,
  edited: unknown,
  stored: unknown,
): boolean {
  return contentKey(field, edited) === contentKey(field, stored);
}

