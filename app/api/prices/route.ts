import { NextResponse } from "next/server";
import { loadPrices, refreshPrices } from "@/lib/price-store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  return NextResponse.json(await loadPrices());
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { skip?: unknown } | null;
  const skip = body?.skip ?? [];
  if (!Array.isArray(skip) || skip.length > 500 || !skip.every((page) => typeof page === "string")) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  return NextResponse.json(await refreshPrices(skip));
}
