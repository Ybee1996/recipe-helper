import { getSql } from "./db";
import {
  MAX_CUSTOM_AISLES,
  aisleKey,
  cleanAisleLabel,
  cleanKeywords,
  guessAisle,
  isBuiltInAisleId,
  isDefaultAisleOrder,
  normalizeAisleOrder,
  parseCustomAisles,
  type AisleId,
  type AisleOverrides,
  type CustomAisle,
} from "./aisles";
import {
  isShoppingItem,
  parseAisleOverrides,
  type ShoppingItem,
  type ShoppingListOp,
  type ShoppingSnapshot,
} from "./shopping-list";

type ShoppingRow = {
  id: string;
  name: string;
  qty: string;
  recipe_id: string | null;
  recipe_title: string | null;
  checked: boolean;
};

let tableReady = false;

/** Row in app_settings (shared with categories) holding the walk order. */
const AISLE_ORDER_SETTING = "shopping_aisle_order";

async function ensureShoppingItemsTable() {
  if (tableReady) return;
  const sql = getSql();
  await sql`
    CREATE TABLE IF NOT EXISTS shopping_items (
      id text PRIMARY KEY,
      name text NOT NULL,
      qty text NOT NULL DEFAULT '',
      recipe_id text,
      recipe_title text,
      checked boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now(),
      sort_key bigint
    )
  `;
  // Manual ordering (drag to reorder). Nullable so older deployments that don't
  // set it keep working; their rows get keys below, after everything else.
  await sql`ALTER TABLE shopping_items ADD COLUMN IF NOT EXISTS sort_key bigint`;
  await backfillSortKeys();
  // Household aisle corrections, keyed by aisleKey(name).
  await sql`
    CREATE TABLE IF NOT EXISTS shopping_aisle_overrides (
      name_key text PRIMARY KEY,
      aisle text NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `;
  // Aisles the household adds itself.
  await sql`
    CREATE TABLE IF NOT EXISTS shopping_aisles (
      id text PRIMARY KEY,
      label text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `;
  await sql`
    ALTER TABLE shopping_aisles
    ADD COLUMN IF NOT EXISTS keywords jsonb NOT NULL DEFAULT '[]'::jsonb
  `;
  // Same definition as lib/categories.ts; whichever runs first creates it.
  await sql`
    CREATE TABLE IF NOT EXISTS app_settings (
      key text PRIMARY KEY,
      value jsonb NOT NULL
    )
  `;
  tableReady = true;
}

/** Give rows without a sort_key one after the current maximum, oldest first. */
async function backfillSortKeys() {
  const sql = getSql();
  await sql`
    UPDATE shopping_items AS s
    SET sort_key = base.max_key + r.rn
    FROM
      (SELECT COALESCE(MAX(sort_key), 0) AS max_key FROM shopping_items) AS base,
      (
        SELECT id, row_number() OVER (ORDER BY created_at, id) AS rn
        FROM shopping_items
        WHERE sort_key IS NULL
      ) AS r
    WHERE s.id = r.id
  `;
}

function rowToItem(row: ShoppingRow): ShoppingItem {
  const item: ShoppingItem = {
    id: row.id,
    name: row.name,
    qty: row.qty ?? "",
    checked: Boolean(row.checked),
  };
  if (row.recipe_id) item.recipeId = row.recipe_id;
  if (row.recipe_title) item.recipeTitle = row.recipe_title;
  return item;
}

export async function loadShoppingItemsFromDb(): Promise<ShoppingItem[]> {
  await ensureShoppingItemsTable();
  const sql = getSql();
  const rows = (await sql`
    SELECT id, name, qty, recipe_id, recipe_title, checked
    FROM shopping_items
    ORDER BY sort_key ASC NULLS LAST, created_at ASC, id ASC
  `) as ShoppingRow[];
  return rows.map(rowToItem).filter(isShoppingItem);
}

function addPayload(items: ShoppingItem[]) {
  const now = Date.now();
  return items.map((item, i) => ({
    id: item.id,
    name: item.name.trim().slice(0, 60),
    qty: item.qty.trim().slice(0, 8),
    recipe_id: item.recipeId?.slice(0, 120) || null,
    recipe_title: item.recipeTitle?.trim().slice(0, 200) || null,
    checked: item.checked,
    created_at: new Date(now + i).toISOString(),
    idx: i + 1,
  }));
}

export async function loadAisleOverridesFromDb(): Promise<AisleOverrides> {
  await ensureShoppingItemsTable();
  const sql = getSql();
  const rows = (await sql`
    SELECT name_key, aisle FROM shopping_aisle_overrides
  `) as { name_key: string; aisle: string }[];
  return parseAisleOverrides(Object.fromEntries(rows.map((r) => [r.name_key, r.aisle])));
}

export async function loadCustomAislesFromDb(): Promise<CustomAisle[]> {
  await ensureShoppingItemsTable();
  const sql = getSql();
  const rows = (await sql`
    SELECT id, label, keywords FROM shopping_aisles ORDER BY created_at ASC, id ASC
  `) as { id: string; label: string; keywords: unknown }[];
  return parseCustomAisles(rows);
}

export async function loadShoppingSnapshot(): Promise<ShoppingSnapshot> {
  const [items, aisleOverrides, customAisles, rawOrder] = await Promise.all([
    loadShoppingItemsFromDb(),
    loadAisleOverridesFromDb(),
    loadCustomAislesFromDb(),
    loadAisleOrderRow(),
  ]);
  const aisleOrder = normalizeAisleOrder(rawOrder, customAisles);
  return { items, aisleOverrides, aisleOrder, customAisles };
}

async function loadAisleOrderRow(): Promise<unknown> {
  await ensureShoppingItemsTable();
  const sql = getSql();
  const rows = (await sql`
    SELECT value FROM app_settings WHERE key = ${AISLE_ORDER_SETTING}
  `) as { value: unknown }[];
  return rows[0]?.value ?? null;
}

/** Send these item names to a household aisle, if it (still) exists. */
async function assignNamesToAisle(id: string, names: string[]) {
  const keys = [...new Set(names.map(aisleKey).filter(Boolean))];
  if (!keys.length) return;
  const sql = getSql();
  await sql`
    INSERT INTO shopping_aisle_overrides (name_key, aisle)
    SELECT k.value, a.id
    FROM jsonb_array_elements_text(${JSON.stringify(keys)}::jsonb) AS k(value)
    JOIN shopping_aisles AS a ON a.id = ${id}
    ON CONFLICT (name_key) DO UPDATE
      SET aisle = EXCLUDED.aisle, updated_at = now()
  `;
}

export async function applyShoppingListOp(
  op: ShoppingListOp,
): Promise<ShoppingSnapshot> {
  await ensureShoppingItemsTable();
  const sql = getSql();

  switch (op.op) {
    case "add": {
      const items = op.items.filter((item) => item.name.trim());
      if (items.length) {
        await sql`
          INSERT INTO shopping_items
            (id, name, qty, recipe_id, recipe_title, checked, created_at, sort_key)
          SELECT
            x.id, x.name, x.qty, x.recipe_id, x.recipe_title, x.checked, x.created_at,
            base.max_key + x.idx
          FROM
            jsonb_to_recordset(${JSON.stringify(addPayload(items))}::jsonb)
              AS x(
                id text,
                name text,
                qty text,
                recipe_id text,
                recipe_title text,
                checked boolean,
                created_at timestamptz,
                idx int
              ),
            (SELECT COALESCE(MAX(sort_key), 0) AS max_key FROM shopping_items) AS base
          ON CONFLICT (id) DO NOTHING
        `;
      }
      break;
    }
    case "remove": {
      if (op.ids.length) {
        await sql`
          DELETE FROM shopping_items
          WHERE id IN (
            SELECT jsonb_array_elements_text(${JSON.stringify(op.ids)}::jsonb)
          )
        `;
      }
      break;
    }
    case "reorder": {
      if (op.ids.length) {
        // Listed ids take keys 1..n; anything else (e.g. added concurrently on
        // another device) moves after them, keeping its relative order.
        await sql`
          WITH listed AS (
            SELECT value AS id, ordinality AS pos
            FROM jsonb_array_elements_text(${JSON.stringify(op.ids)}::jsonb)
              WITH ORDINALITY
          ),
          ranked AS (
            SELECT
              s.id,
              row_number() OVER (
                ORDER BY
                  (l.pos IS NULL),
                  l.pos,
                  s.sort_key NULLS LAST,
                  s.created_at,
                  s.id
              ) AS rn
            FROM shopping_items AS s
            LEFT JOIN listed AS l ON l.id = s.id
          )
          UPDATE shopping_items AS s
          SET sort_key = ranked.rn
          FROM ranked
          WHERE s.id = ranked.id
        `;
      }
      break;
    }
    case "setAisle": {
      const key = aisleKey(op.name);
      if (!key) break;
      // Agreeing with the guess (household keywords, then built-in rules)
      // needs no correction on file.
      if (op.aisle === guessAisle(op.name, await loadCustomAislesFromDb())) {
        await sql`DELETE FROM shopping_aisle_overrides WHERE name_key = ${key}`;
      } else if (!isBuiltInAisleId(op.aisle)) {
        // Only into a household aisle that still exists.
        await sql`
          INSERT INTO shopping_aisle_overrides (name_key, aisle)
          SELECT ${key}, id FROM shopping_aisles WHERE id = ${op.aisle}
          ON CONFLICT (name_key) DO UPDATE
            SET aisle = EXCLUDED.aisle, updated_at = now()
        `;
      } else {
        await sql`
          INSERT INTO shopping_aisle_overrides (name_key, aisle)
          VALUES (${key}, ${op.aisle})
          ON CONFLICT (name_key) DO UPDATE
            SET aisle = EXCLUDED.aisle, updated_at = now()
        `;
      }
      break;
    }
    case "addAisle": {
      const label = cleanAisleLabel(op.aisle.label);
      if (!label) break;
      const keywords = JSON.stringify(cleanKeywords(op.aisle.keywords));
      // Upsert so a retried or undone create is harmless; the cap only
      // applies to new rows.
      await sql`
        INSERT INTO shopping_aisles (id, label, keywords)
        SELECT ${op.aisle.id}, ${label}, ${keywords}::jsonb
        WHERE EXISTS (SELECT 1 FROM shopping_aisles WHERE id = ${op.aisle.id})
          OR (SELECT count(*) FROM shopping_aisles) < ${MAX_CUSTOM_AISLES}
        ON CONFLICT (id) DO UPDATE
          SET label = EXCLUDED.label, keywords = EXCLUDED.keywords
      `;
      await assignNamesToAisle(op.aisle.id, op.names);
      break;
    }
    case "updateAisle": {
      const label = cleanAisleLabel(op.aisle.label);
      if (!label) break;
      // Unlike addAisle, never brings back an aisle deleted elsewhere.
      await sql`
        UPDATE shopping_aisles
        SET label = ${label}, keywords = ${JSON.stringify(cleanKeywords(op.aisle.keywords))}::jsonb
        WHERE id = ${op.aisle.id}
      `;
      await assignNamesToAisle(op.aisle.id, op.names);
      break;
    }
    case "deleteAisle": {
      await sql`DELETE FROM shopping_aisle_overrides WHERE aisle = ${op.id}`;
      await sql`DELETE FROM shopping_aisles WHERE id = ${op.id}`;
      break;
    }
    case "setAisleOrder": {
      const custom = await loadCustomAislesFromDb();
      const order = normalizeAisleOrder(op.order, custom);
      // No row means "default", so later changes to the default reach everyone
      // who never customised it.
      if (isDefaultAisleOrder(order, custom)) {
        await sql`DELETE FROM app_settings WHERE key = ${AISLE_ORDER_SETTING}`;
      } else {
        await sql`
          INSERT INTO app_settings (key, value)
          VALUES (${AISLE_ORDER_SETTING}, ${JSON.stringify(order)}::jsonb)
          ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
        `;
      }
      break;
    }
    case "setChecked": {
      await sql`
        UPDATE shopping_items
        SET checked = ${op.checked}
        WHERE id = ${op.id}
      `;
      break;
    }
    case "updateQtys": {
      const updates = op.updates
        .filter((u) => typeof u.id === "string" && u.id && u.id.length <= 80)
        .map((u) => ({
          id: u.id,
          qty: u.qty.trim().slice(0, 8),
        }));
      if (updates.length) {
        await sql`
          UPDATE shopping_items AS s
          SET qty = u.qty
          FROM jsonb_to_recordset(${JSON.stringify(updates)}::jsonb)
            AS u(id text, qty text)
          WHERE s.id = u.id
        `;
      }
      break;
    }
    case "removeByRecipe": {
      await sql`DELETE FROM shopping_items WHERE recipe_id = ${op.recipeId}`;
      break;
    }
    case "removeByRecipeName": {
      await sql`
        DELETE FROM shopping_items
        WHERE recipe_id = ${op.recipeId} AND btrim(name) = ${op.name}
      `;
      break;
    }
    case "clearChecked": {
      await sql`DELETE FROM shopping_items WHERE checked`;
      break;
    }
    case "clearAll": {
      await sql`DELETE FROM shopping_items`;
      break;
    }
    default: {
      const _never: never = op;
      void _never;
    }
  }

  return loadShoppingSnapshot();
}
