import { NextResponse } from "next/server";
import OpenAI from "openai";
import {
  EXTRACT_IMPORT_RULES,
  EXTRACT_METHOD_RULES,
  recipeFromExtract,
} from "@/lib/recipe-input";
import {
  extractImageCandidates,
  extractStructuredRecipe,
  htmlToText,
  type ImageCandidate,
} from "@/lib/recipe-page";
import { safeFetch, UnsafeUrlError } from "@/lib/safe-fetch";
import type { Recipe } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** How many images to hand back, best first, so the client can fall back. */
const IMAGE_URLS_MAX = 3;

const IMAGE_KIND_LABEL: Record<ImageCandidate["kind"], string> = {
  recipe: "recipe's own image (schema.org)",
  og: "social share image (og:image)",
  twitter: "social share image (twitter:image)",
  page: "image in the article",
};

function describeCandidates(candidates: ImageCandidate[]): string {
  return candidates
    .map(
      (c, i) =>
        `${i}. [${IMAGE_KIND_LABEL[c.kind]}]${c.alt ? ` alt="${c.alt}"` : ""} ${c.url}`,
    )
    .join("\n");
}

/**
 * Best-first image URLs: the model's pick, then the page's declared images
 * (schema.org, then og/twitter) as fallbacks if the pick fails to load.
 * `pick` null means the model judged none to be the dish; undefined means it
 * gave no usable answer, so the declared images are used on their own.
 */
function rankImages(candidates: ImageCandidate[], pick: number | null | undefined): string[] {
  if (pick === null) return [];
  const ranked: string[] = [];
  if (pick !== undefined) ranked.push(candidates[pick].url);
  for (const c of candidates) {
    if (c.kind !== "page" && !ranked.includes(c.url)) ranked.push(c.url);
  }
  return ranked.slice(0, IMAGE_URLS_MAX);
}

function asImageIndex(value: unknown, count: number): number | null | undefined {
  if (value === null) return null;
  const n = typeof value === "string" && value.trim() ? Number(value) : value;
  return typeof n === "number" && Number.isInteger(n) && n >= 0 && n < count ? n : undefined;
}

async function fetchPage(url: string): Promise<string> {
  const res = await safeFetch(url, {
    headers: {
      // Many recipe sites 403 or serve a stripped page to unknown bots.
      "User-Agent":
        "Mozilla/5.0 (compatible; recipe-helper/0.1; +https://github.com/ybee1996/recipe-helper)",
      Accept: "text/html,application/xhtml+xml",
      "Accept-Language": "en",
    },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    throw new Error(`Could not fetch URL (${res.status})`);
  }
  return res.text();
}

export async function POST(req: Request) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "Add OPENAI_API_KEY to enable URL import. You can still add a recipe by hand." },
      { status: 501 },
    );
  }

  const body = (await req.json()) as { url?: string };
  const url = body.url?.trim() ?? "";
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return NextResponse.json({ error: "Paste a valid http(s) URL" }, { status: 400 });
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return NextResponse.json({ error: "Paste a valid http(s) URL" }, { status: 400 });
  }

  let html: string;
  try {
    html = await fetchPage(parsed.toString());
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof UnsafeUrlError ||
          (err instanceof Error && err.message.startsWith("Could not fetch URL"))
            ? err.message
            : "Could not fetch that URL",
      },
      { status: 400 },
    );
  }
  const structured = extractStructuredRecipe(html);
  const pageText = htmlToText(html);
  const imageCandidates = extractImageCandidates(html, parsed.toString());
  if (!structured && pageText.length < 40) {
    return NextResponse.json(
      { error: "That page did not have enough recipe text" },
      { status: 400 },
    );
  }

  const openai = new OpenAI({ apiKey });
  const source =
    (structured
      ? `STRUCTURED RECIPE DATA (authoritative; the method below is complete):\n${structured.text}\n\n`
      : "") +
    `PAGE TEXT:\n${pageText}` +
    (imageCandidates.length
      ? `\n\nIMAGE CANDIDATES:\n${describeCandidates(imageCandidates)}`
      : "");
  const imageRule = imageCandidates.length
    ? " Also return imageIndex: the number of the IMAGE CANDIDATE most likely to be a photo of the " +
      "finished dish, or null if none is. The recipe's own image is usually right; prefer it, then a " +
      "social share image, unless its URL or alt text shows it is a logo, a person, an advert, a " +
      "step-by-step or ingredients shot, or a different dish. Return only the number, never a URL."
    : "";

  type Extracted = { recipe: Recipe; imageIndex: number | null | undefined };

  async function extract(note = ""): Promise<Extracted | null> {
    const completion = await openai.chat.completions.create({
      model: process.env.OPENAI_CHAT_MODEL ?? "gpt-4o-mini",
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            "Extract a single recipe as JSON matching this schema: " +
            "id, title, source='web', sourceUrl, protein (chicken|beef|pork|fish|veggie|dessert|other; use dessert for sweets, cakes, puddings), " +
            "cookTimeMin, servings, tags[], allergens[] (gluten,milk,egg,soy,peanut,tree_nut," +
            "mustard,sulphites,sesame,celery,fish,crustacean), " +
            "ingredients[{name,qty2}], pantry[], tools[], steps[{n,title,text}], " +
            "nutrition{kcal,protein_g,fat_g,carbs_g} if present, highProtein (protein_g>=30). " +
            "qty2 is the listed quantity. If servings aren't 2, still put the listed qty in qty2. " +
            EXTRACT_IMPORT_RULES +
            " " +
            EXTRACT_METHOD_RULES +
            imageRule +
            note,
        },
        {
          role: "user",
          content: `URL: ${parsed.toString()}\n\n${source}`,
        },
      ],
    });
    const choice = completion.choices[0];
    // A truncated JSON response would otherwise parse-fail or silently lose trailing steps.
    if (choice?.finish_reason === "length") return null;
    try {
      const raw = JSON.parse(choice?.message?.content || "{}") as Record<string, unknown>;
      const recipe = recipeFromExtract(raw, parsed.toString());
      if (!recipe) return null;
      return { recipe, imageIndex: asImageIndex(raw.imageIndex, imageCandidates.length) };
    } catch {
      return null;
    }
  }

  const expected = structured?.steps.length ?? 0;
  let result = await extract();
  if (result && result.recipe.steps.length < expected) {
    result =
      (await extract(
        ` The source has ${expected} method steps; your previous answer had ${result.recipe.steps.length}. ` +
          `Return all ${expected}, none merged or dropped.`,
      )) ?? result;
  }
  if (!result) {
    return NextResponse.json(
      { error: "Could not extract a recipe from that page" },
      { status: 422 },
    );
  }
  const { recipe } = result;
  // Last resort: never ship a method shorter than what the page published.
  if (structured && recipe.steps.length < expected) {
    recipe.steps = structured.steps.map((text, i) => ({ n: i + 1, title: `Step ${i + 1}`, text }));
  }

  return NextResponse.json({
    recipe,
    imageUrls: rankImages(imageCandidates, result.imageIndex),
  });
}
