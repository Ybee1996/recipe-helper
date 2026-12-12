import { NextResponse } from "next/server";
import { safeFetch, UnsafeUrlError } from "@/lib/safe-fetch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const ALLOWED_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/avif",
]);
/** Stays under the 4.5 MB function response limit on Vercel. */
const MAX_BYTES = 4 * 1024 * 1024;

/**
 * Download an image a recipe page links to, so the browser can turn it into
 * the recipe's photo. Browsers cannot read the pixels of a cross-origin image
 * into a canvas, so it has to come through our own origin.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { url?: unknown } | null;
  let url: URL;
  try {
    url = new URL(typeof body?.url === "string" ? body.url : "");
  } catch {
    return NextResponse.json({ error: "Invalid image URL" }, { status: 400 });
  }

  let res: Response;
  try {
    res = await safeFetch(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; recipe-helper/0.1; +https://github.com/ybee1996/recipe-helper)",
        Accept: "image/avif,image/webp,image/jpeg,image/png,*/*;q=0.5",
      },
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    const status = err instanceof UnsafeUrlError ? 400 : 502;
    return NextResponse.json({ error: "Could not fetch image" }, { status });
  }
  if (!res.ok || !res.body) {
    await res.body?.cancel();
    return NextResponse.json({ error: "Could not fetch image" }, { status: 502 });
  }

  const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!ALLOWED_TYPES.has(type)) {
    await res.body.cancel();
    return NextResponse.json({ error: "Not a supported image" }, { status: 415 });
  }
  const declared = Number(res.headers.get("content-length"));
  if (declared > MAX_BYTES) {
    await res.body.cancel();
    return NextResponse.json({ error: "Image is too large" }, { status: 413 });
  }

  // Read with a cap: content-length can be missing or wrong.
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      return NextResponse.json({ error: "Image is too large" }, { status: 413 });
    }
    chunks.push(value);
  }

  return new Response(Buffer.concat(chunks), {
    headers: {
      "Content-Type": type,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
