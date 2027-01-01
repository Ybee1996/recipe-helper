import type { Recipe } from "./types";

/** Chopping and getting things out, which cards rarely put a time on. */
const PREP_MINUTES = 15;

/** Times inside another step's time: "for the last 5 mins", "4 mins each side". */
const INSIDE =
  /(?:last|remaining|after|about|for another|been in the oven for)\s+\d+(?:\s*[-–]\s*\d+)?\s*(?:mins?|minutes?)|\d+(?:\s*[-–]\s*\d+)?\s*(?:mins?|minutes?)\s+(?:each side|before)|every\s+\d+\s*(?:mins?|minutes?)/gi;
const TIME = /(\d+)(?:\s*[-–]\s*(\d+))?\s*(mins?|minutes?|hours?|hrs?)\b/gi;
const AT_ONCE = /\b(?:meanwhile|while)\b/i;

const estimates = new WeakMap<Recipe, number | null>();

/** A rough total from the times in the method, to the nearest 5 minutes up, or null. */
export function estimateCookTime(recipe: Recipe): number | null {
  const known = estimates.get(recipe);
  if (known !== undefined) return known;
  let total = 0;
  let longest = 0;
  for (const { text } of recipe.steps) {
    let step = 0;
    for (const [, low, high, unit] of text.replace(INSIDE, " ").matchAll(TIME)) {
      step += Number(high ?? low) * (/^h/i.test(unit) ? 60 : 1);
    }
    total += step;
    longest = Math.max(longest, step);
  }
  // The longest step usually looks after itself while the rest is done.
  const atOnce = recipe.steps.some(({ text }) => AT_ONCE.test(text));
  const cooking = atOnce ? Math.max(longest, total - longest) : total;
  const estimate = total ? Math.ceil((cooking + PREP_MINUTES) / 5) * 5 : null;
  estimates.set(recipe, estimate);
  return estimate;
}

/** The recipe's own time, or an estimate. */
export const cookMinutes = (recipe: Recipe) => recipe.cookTimeMin || estimateCookTime(recipe);
