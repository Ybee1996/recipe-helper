import { NextResponse } from "next/server";
import {
  AISLES,
  MAX_CUSTOM_AISLES,
  MAX_AISLE_KEYWORDS,
  cleanAisleLabel,
  cleanKeywords,
  isAisleId,
  isCustomAisleId,
} from "@/lib/aisles";
import { applyShoppingListOp, loadShoppingSnapshot } from "@/lib/shopping-list-store";
import { isShoppingItem, type ShoppingListOp } from "@/lib/shopping-list";

export const dynamic = "force-dynamic";

function isShortStringList(value: unknown, maxItems: number, maxLength: number): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= maxItems &&
    value.every((entry) => typeof entry === "string" && entry.length <= maxLength)
  );
}

function parseOp(body: unknown): ShoppingListOp | null {
  if (!body || typeof body !== "object") return null;
  const raw = body as { op?: unknown };

  switch (raw.op) {
    case "add": {
      const items = (raw as { items?: unknown }).items;
      if (!Array.isArray(items) || items.length > 200) return null;
      const parsed = items.filter(isShoppingItem);
      if (parsed.length !== items.length) return null;
      return { op: "add", items: parsed };
    }
    case "remove": {
      const ids = (raw as { ids?: unknown }).ids;
      if (
        !Array.isArray(ids) ||
        ids.length === 0 ||
        ids.length > 200 ||
        !ids.every((id) => typeof id === "string" && id.length > 0 && id.length <= 80)
      ) {
        return null;
      }
      return { op: "remove", ids };
    }
    case "reorder": {
      const ids = (raw as { ids?: unknown }).ids;
      if (
        !Array.isArray(ids) ||
        ids.length === 0 ||
        ids.length > 500 ||
        !ids.every((id) => typeof id === "string" && id.length > 0 && id.length <= 80) ||
        new Set(ids).size !== ids.length
      ) {
        return null;
      }
      return { op: "reorder", ids };
    }
    case "setAisle": {
      const { name, aisle } = raw as { name?: unknown; aisle?: unknown };
      if (typeof name !== "string" || !name.trim() || name.length > 120) return null;
      if (!isAisleId(aisle)) return null;
      return { op: "setAisle", name: name.trim(), aisle };
    }
    case "setAisleOrder": {
      const order = (raw as { order?: unknown }).order;
      if (
        !Array.isArray(order) ||
        order.length > AISLES.length + MAX_CUSTOM_AISLES ||
        !order.every(isAisleId) ||
        new Set(order).size !== order.length
      ) {
        return null;
      }
      return { op: "setAisleOrder", order };
    }
    case "addAisle":
    case "updateAisle": {
      const { aisle, names } = raw as { aisle?: unknown; names?: unknown };
      if (!aisle || typeof aisle !== "object") return null;
      const { id, label, keywords = [] } = aisle as {
        id?: unknown;
        label?: unknown;
        keywords?: unknown;
      };
      const clean = cleanAisleLabel(label);
      if (!isCustomAisleId(id) || !clean) return null;
      if (!isShortStringList(names, 100, 120)) return null;
      if (!isShortStringList(keywords, MAX_AISLE_KEYWORDS, 60)) return null;
      return {
        op: raw.op,
        aisle: { id, label: clean, keywords: cleanKeywords(keywords) },
        names,
      };
    }
    case "deleteAisle": {
      const { id } = raw as { id?: unknown };
      if (!isCustomAisleId(id)) return null;
      return { op: "deleteAisle", id };
    }
    case "setChecked": {
      const { id, checked } = raw as { id?: unknown; checked?: unknown };
      if (typeof id !== "string" || !id || id.length > 80) return null;
      if (typeof checked !== "boolean") return null;
      return { op: "setChecked", id, checked };
    }
    case "updateQtys": {
      const updates = (raw as { updates?: unknown }).updates;
      if (!Array.isArray(updates) || updates.length === 0 || updates.length > 200) {
        return null;
      }
      const parsed: { id: string; qty: string }[] = [];
      for (const entry of updates) {
        if (!entry || typeof entry !== "object") return null;
        const { id, qty } = entry as { id?: unknown; qty?: unknown };
        if (typeof id !== "string" || !id || id.length > 80) return null;
        if (typeof qty !== "string") return null;
        parsed.push({ id, qty: qty.trim().slice(0, 8) });
      }
      return { op: "updateQtys", updates: parsed };
    }
    case "removeByRecipe": {
      const recipeId = (raw as { recipeId?: unknown }).recipeId;
      if (typeof recipeId !== "string" || !recipeId) return null;
      return { op: "removeByRecipe", recipeId };
    }
    case "removeByRecipeName": {
      const { recipeId, name } = raw as { recipeId?: unknown; name?: unknown };
      if (typeof recipeId !== "string" || !recipeId) return null;
      if (typeof name !== "string" || !name.trim()) return null;
      return { op: "removeByRecipeName", recipeId, name: name.trim() };
    }
    case "clearChecked":
      return { op: "clearChecked" };
    case "clearAll":
      return { op: "clearAll" };
    default:
      return null;
  }
}

export async function GET() {
  return NextResponse.json(await loadShoppingSnapshot());
}

export async function POST(req: Request) {
  const op = parseOp(await req.json().catch(() => null));
  if (!op) {
    return NextResponse.json({ error: "Invalid shopping list update" }, { status: 400 });
  }
  return NextResponse.json(await applyShoppingListOp(op));
}
