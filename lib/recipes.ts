import type { Recipe, RecipeSource, UserRecipeOverlay } from "./types";
import { isProtein } from "./types";
import { getSql } from "./db";
import { parseOverlay } from "./user-store";
import { deleteCalendarEntriesForRecipe } from "./calendar-store";

export { isProtein } from "./types";

export type RecipeRow = {
  id: string;
  title: string;
  protein: string;
  source: string;
  data: unknown;
  overlay: unknown;
};

export function isRecipe(value: unknown): value is Recipe {
  if (!value || typeof value !== "object") return false;
  const r = value as Recipe;
  return typeof r.id === "string" && typeof r.title === "string";
}

export function slugId(text: string, prefix = "web"): string {
  const slug =
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "recipe";
  return `${prefix}-${slug}`;
}

export function toStoredData(
  recipe: Recipe,
): Omit<
  Recipe,
  | "rating"
  | "note"
  | "imageUrl"
  | "originalImageUrl"
  | "imageFocus"
  | "favourite"
  | "pinned"
> {
  const {
    rating: _rating,
    note: _note,
    imageUrl: _imageUrl,
    originalImageUrl: _originalImageUrl,
    imageFocus: _imageFocus,
    favourite: _favourite,
    pinned: _pinned,
    ...data
  } = recipe;
  return data;
}

export function applyOverlay(recipe: Recipe, overlay?: UserRecipeOverlay): Recipe {
  if (!overlay) return { ...recipe, favourite: false, pinned: false };
  return {
    ...recipe,
    title: overlay.title ?? recipe.title,
    rating: overlay.rating ?? null,
    note: overlay.note ?? null,
    imageUrl: overlay.imageUrl ?? null,
    originalImageUrl: overlay.originalImageUrl ?? null,
    imageFocus: overlay.imageFocus ?? null,
    favourite: overlay.favourite === true,
    pinned: overlay.pinned === true,
    protein: overlay.protein ?? recipe.protein,
    cookTimeMin:
      overlay.cookTimeMin !== undefined ? overlay.cookTimeMin : recipe.cookTimeMin,
    servings: overlay.servings ?? recipe.servings,
    ingredients: overlay.ingredients ?? recipe.ingredients,
    pantry: overlay.pantry ?? recipe.pantry,
    steps: overlay.steps ?? recipe.steps,
  };
}

function rowToRecipe(row: RecipeRow): Recipe | null {
  if (!isRecipe(row.data)) return null;
  const data = row.data;
  const source: RecipeSource = data.source === "hellofresh" ? "hellofresh" : "web";
  const recipe: Recipe = {
    ...data,
    id: row.id,
    title: row.title,
    protein: isProtein(row.protein)
      ? row.protein
      : isProtein(data.protein)
        ? data.protein
        : "other",
    source,
    highProtein: data.highProtein || (data.nutrition?.protein_g ?? 0) >= 30,
    ingredients: data.ingredients ?? [],
    pantry: data.pantry ?? [],
    tools: data.tools ?? [],
    steps: data.steps ?? [],
    tags: data.tags ?? [],
    allergens: data.allergens ?? [],
    servings: data.servings || 2,
  };
  return applyOverlay(recipe, parseOverlay(row.overlay) ?? undefined);
}

let archiveColumnReady = false;

async function ensureArchiveColumn() {
  if (archiveColumnReady) return;
  const sql = getSql();
  await sql`ALTER TABLE recipes ADD COLUMN IF NOT EXISTS archived_at timestamptz`;
  archiveColumnReady = true;
}

export async function loadRecipes(): Promise<Recipe[]> {
  await ensureArchiveColumn();
  const sql = getSql();
  const rows = (await sql`
    SELECT id, title, protein, source, data, overlay
    FROM recipes
    WHERE archived_at IS NULL
    ORDER BY title
  `) as RecipeRow[];
  const recipes: Recipe[] = [];
  for (const row of rows) {
    const recipe = rowToRecipe(row);
    if (recipe) recipes.push(recipe);
  }
  return recipes;
}

export async function getRecipe(id: string): Promise<Recipe | undefined> {
  await ensureArchiveColumn();
  const sql = getSql();
  const rows = (await sql`
    SELECT id, title, protein, source, data, overlay
    FROM recipes
    WHERE id = ${id} AND archived_at IS NULL
  `) as RecipeRow[];
  if (!rows[0]) return undefined;
  return rowToRecipe(rows[0]) ?? undefined;
}

export async function recipeIdExists(id: string): Promise<boolean> {
  await ensureArchiveColumn();
  const sql = getSql();
  const rows = (await sql`
    SELECT id FROM recipes WHERE id = ${id}
  `) as { id: string }[];
  return Boolean(rows[0]);
}

export async function archiveRecipe(id: string): Promise<boolean> {
  await ensureArchiveColumn();
  const sql = getSql();
  const rows = (await sql`
    UPDATE recipes
    SET archived_at = now(), updated_at = now()
    WHERE id = ${id} AND archived_at IS NULL
    RETURNING id
  `) as { id: string }[];
  if (!rows[0]) return false;
  await deleteCalendarEntriesForRecipe(id);
  return true;
}

export async function insertRecipe(recipe: Recipe): Promise<"ok" | "conflict"> {
  const existing = await recipeIdExists(recipe.id);
  if (existing) return "conflict";
  const sql = getSql();
  const data = toStoredData(recipe);
  await sql`
    INSERT INTO recipes (id, title, protein, source, data, overlay, updated_at)
    VALUES (
      ${recipe.id},
      ${recipe.title},
      ${recipe.protein},
      ${recipe.source},
      ${JSON.stringify(data)}::jsonb,
      '{}'::jsonb,
      now()
    )
  `;
  return "ok";
}
