import { NextResponse } from "next/server";
import type { PriceCheck } from "@/lib/price-checks";
import { forgetCheck, storeChecks } from "@/lib/price-store";
import { SHOPS } from "@/lib/prices";

export const dynamic = "force-dynamic";

const text = (value: unknown) => typeof value === "string" && value.length > 0 && value.length <= 200;
const pence = (value: unknown) => Number.isInteger(value) && (value as number) > 0 && (value as number) <= 100_000;

function isCheck(value: unknown): value is Omit<PriceCheck, "at"> {
  const check = value as PriceCheck | null;
  return (
    !!check &&
    SHOPS.some(({ id }) => id === check.shop) &&
    text(check.item) &&
    text(check.pack) &&
    Number.isFinite(check.size) &&
    check.size > 0 &&
    pence(check.pence) &&
    pence(check.shown) &&
    typeof check.guess === "boolean" &&
    (check.insteadOf === null || text(check.insteadOf)) &&
    (check.standard === null || check.standard === "free_range" || check.standard === "organic")
  );
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { checks?: unknown } | null;
  const checks = body?.checks;
  if (!Array.isArray(checks) || !checks.length || checks.length > 200 || !checks.every(isCheck)) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  await storeChecks(checks);
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const body = (await req.json().catch(() => null)) as { shop?: unknown; item?: unknown; pack?: unknown } | null;
  const { shop, item, pack } = body ?? {};
  if (!SHOPS.some(({ id }) => id === shop) || !text(item) || !text(pack)) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  await forgetCheck({ shop: shop as string, item: item as string, pack: pack as string });
  return NextResponse.json({ ok: true });
}
