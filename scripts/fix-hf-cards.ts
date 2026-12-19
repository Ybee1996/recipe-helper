/**
 * Review HelloFresh recipes against hand-checked transcriptions of the printed
 * cards in data/hf-cards/*.json, and restore method text and ingredients that
 * the first automated PDF reading left out or misread.
 *
 *   npm run hf:review                 dry run against the database: prints every difference
 *   npm run hf:review -- --apply      write the fixes (backs up the rows it changes first)
 *   npm run hf:review -- --files      review data/recipes/*.json instead (with --apply, rewrite them)
 *
 * Options:
 *   --only <id,id>      limit to these recipe ids
 *   --replace-edits     also drop in-app edits of steps/ingredients that would hide the fix
 *   --verbose           print unchanged step text around each difference
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { neon } from "@neondatabase/serverless";
import { loadEnv } from "./load-env";
import {
  cardFields,
  matchCard,
  reviewIsClean,
  reviewRecipe,
  type CardFields,
  type HfCard,
  type RecipeReview,
} from "../lib/hf-cards";
import type { Ingredient, Step } from "../lib/types";

loadEnv();

const ROOT = process.cwd();
const CARDS_DIR = path.join(ROOT, "data", "hf-cards");
const RECIPES_DIR = path.join(ROOT, "data", "recipes");
const BACKUP_DIR = path.join(ROOT, "backups");

const args = process.argv.slice(2);
const APPLY = args.includes("--apply");
const FILES = args.includes("--files");
const REPLACE_EDITS = args.includes("--replace-edits");
const VERBOSE = args.includes("--verbose");
const onlyIdx = args.indexOf("--only");
const ONLY = onlyIdx >= 0 ? new Set((args[onlyIdx + 1] ?? "").split(",")) : null;

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code: string) => (s: string) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
const green = paint("32");
const red = paint("31");
const dim = paint("2");
const bold = paint("1");

interface Target {
  id: string;
  title: string;
  protein: string;
  fields: CardFields;
  /** Fields the household edited in the app; these show instead of the stored ones. */
  editedFields: (keyof CardFields)[];
  archived: boolean;
}

function loadCards(): HfCard[] {
  return readdirSync(CARDS_DIR)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .flatMap((f) => JSON.parse(readFileSync(path.join(CARDS_DIR, f), "utf8")) as HfCard[]);
}

function fieldsOf(data: Record<string, unknown>): CardFields {
  return {
    ingredients: (data.ingredients as Ingredient[] | undefined) ?? [],
    pantry: (data.pantry as Ingredient[] | undefined) ?? [],
    steps: (data.steps as Step[] | undefined) ?? [],
  };
}

function editedFieldsOf(overlay: unknown): (keyof CardFields)[] {
  if (!overlay || typeof overlay !== "object") return [];
  return (["ingredients", "pantry", "steps"] as const).filter(
    (k) => (overlay as Record<string, unknown>)[k] !== undefined,
  );
}

function printReview(target: Target, card: HfCard, score: number, review: RecipeReview) {
  const where = `${card.pdf.file} p.${card.pdf.page}`;
  console.log(
    `\n${bold(target.id)}  ${target.title}  ${dim(`← ${where} (match ${score.toFixed(2)})`)}`,
  );
  for (const change of review.stepChanges) {
    const label = change.missingWords
      ? red(`${change.missingWords} word(s) missing`)
      : change.extraWords
        ? `${change.extraWords} word(s) not on card`
        : dim("layout only (sub-step letters, dashes, fractions)");
    console.log(`  step ${change.n} ${change.title}: ${label}`);
    if (!change.missingWords && !change.extraWords && !VERBOSE) continue;
    const line = change.diff
      .map((d) => {
        if (d.op === "add") return green(`[+ ${d.text}]`);
        if (d.op === "drop") return red(`[- ${d.text}]`);
        if (VERBOSE) return d.text;
        const w = d.text.split(" ");
        return w.length > 8 ? dim(`${w.slice(0, 3).join(" ")} … ${w.slice(-3).join(" ")}`) : d.text;
      })
      .join(" ");
    console.log(`    ${line}`);
  }
  for (const c of review.ingredientChanges) {
    const fmt = (i?: Ingredient) =>
      i ? `${i.name} ${i.qty2} / ${i.qty3 ?? "-"} / ${i.qty4 ?? "-"}${i.pantry ? " (pantry)" : ""}` : "";
    if (c.kind === "missing") console.log(`  ingredient ${green(`+ ${fmt(c.after)}`)}`);
    else if (c.kind === "extra") console.log(`  ingredient ${red(`- ${fmt(c.before)}`)}`);
    else console.log(`  ingredient ${fmt(c.before)}  →  ${fmt(c.after)}`);
  }
  if (target.editedFields.length) {
    const note = REPLACE_EDITS
      ? "in-app edits of these will be replaced by the card"
      : "edited in the app: the edit keeps showing over this fix (use --replace-edits to replace it)";
    console.log(`  ${bold("note")}: ${target.editedFields.join(", ")} ${note}`);
  }
}

type Plan = { target: Target; card: HfCard; fields: CardFields };

function review(targets: Target[], cards: HfCard[]): Plan[] {
  const plans: Plan[] = [];
  const usedCards = new Set<string>();
  const unmatched: string[] = [];
  let clean = 0;
  let missingText = 0;

  for (const target of targets) {
    if (ONLY && !ONLY.has(target.id)) continue;
    const match = matchCard(target.fields, cards);
    if (match.kind === "none") {
      const best = match.best
        ? ` (closest ${match.best.card.key} at ${match.best.score.toFixed(2)})`
        : "";
      unmatched.push(`${target.id}  ${target.title}${best}`);
      continue;
    }
    if (match.kind === "ambiguous") {
      const list = match.candidates
        .map((c) => `${c.card.key} ${c.score.toFixed(2)}`)
        .join(", ");
      unmatched.push(`${target.id}  ${target.title}  (ambiguous: ${list}) — not changed`);
      continue;
    }
    usedCards.add(match.card.key);
    const fields = cardFields(match.card, target.fields);
    const result = reviewRecipe(target.fields, fields);
    if (reviewIsClean(result)) {
      clean += 1;
      continue;
    }
    if (result.stepChanges.some((c) => c.missingWords > 0)) missingText += 1;
    printReview(target, match.card, match.score, result);
    plans.push({ target, card: match.card, fields });
  }

  const unusedCards = cards.filter((c) => !usedCards.has(c.key));
  console.log(`\n${bold("Summary")}`);
  console.log(`  ${targets.length} HelloFresh recipes checked against ${cards.length} cards`);
  console.log(`  ${clean} already match their card`);
  console.log(`  ${plans.length} differ from their card (${missingText} with method text missing)`);
  if (unmatched.length) {
    console.log(`  ${unmatched.length} not matched to a card, left alone:`);
    for (const line of unmatched) console.log(`    ${line}`);
  }
  if (unusedCards.length) {
    console.log(`  ${unusedCards.length} cards no recipe matched (not in the database yet?):`);
    for (const c of unusedCards) console.log(`    ${c.key}  ${c.title ?? c.dishGuess}`);
  }
  return plans;
}

async function runDatabase(cards: HfCard[]) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("Set DATABASE_URL in .env.local");
    process.exit(1);
  }
  const sql = neon(url);
  const rows = (await sql`
    SELECT id, title, protein, data, overlay, archived_at
    FROM recipes
    WHERE source = 'hellofresh' OR data->>'source' = 'hellofresh'
    ORDER BY id
  `) as {
    id: string;
    title: string;
    protein: string;
    data: Record<string, unknown>;
    overlay: Record<string, unknown>;
    archived_at: string | null;
  }[];

  const targets: Target[] = rows.map((row) => ({
    id: row.id,
    title: (row.overlay?.title as string | undefined) ?? row.title,
    protein: row.protein,
    fields: fieldsOf(row.data),
    editedFields: editedFieldsOf(row.overlay),
    archived: row.archived_at !== null,
  }));
  const plans = review(targets, cards);

  if (!APPLY) {
    if (plans.length) console.log(`\nDry run: nothing written. Re-run with --apply to fix ${plans.length} recipe(s).`);
    return;
  }
  if (!plans.length) return;

  mkdirSync(BACKUP_DIR, { recursive: true });
  const ids = new Set(plans.map((p) => p.target.id));
  const backupFile = path.join(
    BACKUP_DIR,
    `hf-cards-${new Date().toISOString().replace(/[:.]/g, "-")}.json`,
  );
  writeFileSync(
    backupFile,
    JSON.stringify(rows.filter((r) => ids.has(r.id)), null, 2) + "\n",
  );
  console.log(`\nBacked up ${ids.size} row(s) to ${path.relative(ROOT, backupFile)}`);

  const queries = plans.map(({ target, fields }) => {
    const patch = JSON.stringify(fields);
    const dropEdits = REPLACE_EDITS ? target.editedFields : [];
    return sql`
      UPDATE recipes
      SET data = data || ${patch}::jsonb,
          overlay = overlay - ${dropEdits}::text[],
          updated_at = now()
      WHERE id = ${target.id}
    `;
  });
  await sql.transaction(queries);
  console.log(`Updated ${plans.length} recipe(s).`);
}

/**
 * Replace one recipe's ingredients, pantry and steps blocks in the hand-kept
 * file text, one item per line like the rest of it, leaving all else as is.
 */
function replaceBlocks(raw: string, id: string, fields: CardFields): string {
  const start = raw.indexOf(`"id": ${JSON.stringify(id)}`);
  if (start === -1) throw new Error(`${id} not found`);
  const end = raw.indexOf("\n  }", start);
  let block = raw.slice(start, end);
  const inline = (v: unknown) =>
    JSON.stringify(v).replace(/([,:])(?=["{[\d-]|true|false|null)/g, "$1 ");
  for (const key of ["ingredients", "pantry", "steps"] as const) {
    const items = fields[key].map((v) => `      ${inline(v)}`).join(",\n");
    const next = items.length ? `"${key}": [\n${items}\n    ]` : `"${key}": []`;
    const re = new RegExp(`"${key}": \\[(?:\\]|\\n[\\s\\S]*?\\n    \\])`);
    if (!re.test(block)) throw new Error(`${id}: no ${key} block`);
    block = block.replace(re, () => next);
  }
  return raw.slice(0, start) + block + raw.slice(end);
}

function runFiles(cards: HfCard[]) {
  const files = readdirSync(RECIPES_DIR).filter((f) => f.endsWith(".json")).sort();
  const docs = files.map((file) => ({
    file,
    list: JSON.parse(readFileSync(path.join(RECIPES_DIR, file), "utf8")) as Record<string, unknown>[],
  }));
  const targets: Target[] = docs.flatMap(({ list }) =>
    list
      .filter((r) => r.source === "hellofresh")
      .map((r) => ({
        id: String(r.id),
        title: String(r.title),
        protein: String(r.protein),
        fields: fieldsOf(r),
        editedFields: [],
        archived: false,
      })),
  );
  const plans = review(targets, cards);
  if (!APPLY) {
    if (plans.length) console.log(`\nDry run: nothing written. Re-run with --apply to rewrite the JSON files.`);
    return;
  }
  const byId = new Map(plans.map((p) => [p.target.id, p.fields]));
  for (const { file, list } of docs) {
    const ids = list.map((r) => String(r.id)).filter((id) => byId.has(id));
    if (!ids.length) continue;
    const filePath = path.join(RECIPES_DIR, file);
    let raw = readFileSync(filePath, "utf8");
    for (const id of ids) raw = replaceBlocks(raw, id, byId.get(id)!);
    writeFileSync(filePath, raw);
    console.log(`rewrote ${ids.length} recipe(s) in data/recipes/${file}`);
  }
}

async function main() {
  const cards = loadCards();
  if (FILES) runFiles(cards);
  else await runDatabase(cards);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
