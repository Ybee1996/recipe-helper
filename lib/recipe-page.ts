const PAGE_TEXT_MAX = 60000;

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  deg: "°",
  frac12: "½",
  frac14: "¼",
  frac34: "¾",
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (match, code: string) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : match;
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

/** Flatten HTML to readable text, keeping line breaks so list items and steps stay separate. */
export function htmlToText(html: string): string {
  let body = html;
  // Prefer the article/main region so page chrome doesn't eat the length budget.
  const region = body.match(/<(main|article)\b[\s\S]*?<\/\1>/i);
  if (region && region[0].length > 500) body = region[0];

  const text = body
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form|iframe)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|ul|ol|h[1-6]|section|tr|table|figure|blockquote)>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<[^>]+>/g, " ");

  return decodeEntities(text)
    .replace(/[ \t\f\v ]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, PAGE_TEXT_MAX);
}

type Json = unknown;

function isRecord(value: Json): value is Record<string, Json> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function hasType(node: Record<string, Json>, type: string): boolean {
  const t = node["@type"];
  return t === type || (Array.isArray(t) && t.includes(type));
}

function findRecipeNode(node: Json): Record<string, Json> | null {
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findRecipeNode(item);
      if (found) return found;
    }
    return null;
  }
  if (!isRecord(node)) return null;
  if (hasType(node, "Recipe")) return node;
  return findRecipeNode(node["@graph"]) ?? findRecipeNode(node["mainEntity"]);
}

function flattenInstructions(value: Json, out: string[]): void {
  if (typeof value === "string") {
    const text = decodeEntities(value.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " "))
      .replace(/[ \t]+/g, " ")
      .trim();
    if (text) out.push(text);
  } else if (Array.isArray(value)) {
    for (const item of value) flattenInstructions(item, out);
  } else if (isRecord(value)) {
    if (hasType(value, "HowToSection")) {
      const name = typeof value.name === "string" ? value.name.trim() : "";
      if (name) out.push(`[${name}]`);
      flattenInstructions(value.itemListElement, out);
    } else {
      flattenInstructions(value.text ?? value.name ?? value.itemListElement, out);
    }
  }
}

function asList(value: Json): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(asList);
  return [];
}

function numberSteps(flat: string[]): string[] {
  let n = 0;
  return flat.map((s) => (/^\[.*\]$/.test(s) ? s : `${++n}. ${s}`));
}

export type StructuredRecipe = {
  /** Text block to hand to the model as the authoritative source. */
  text: string;
  /** Method steps exactly as published (section headings excluded). */
  steps: string[];
};

/** Pull the schema.org Recipe from JSON-LD, which most recipe sites publish in full. */
/** Every schema.org Recipe node published as JSON-LD, in page order. */
function* recipeNodes(html: string): Generator<Record<string, Json>> {
  const blocks = html.matchAll(
    /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  );
  for (const block of blocks) {
    let data: Json;
    try {
      data = JSON.parse(block[1].trim());
    } catch {
      continue;
    }
    const recipe = findRecipeNode(data);
    if (recipe) yield recipe;
  }
}

export function extractStructuredRecipe(html: string): StructuredRecipe | null {
  for (const recipe of recipeNodes(html)) {
    const flat: string[] = [];
    flattenInstructions(recipe.recipeInstructions, flat);
    const steps = flat.filter((s) => !/^\[.*\]$/.test(s));
    if (steps.length === 0) continue;

    const ingredients = asList(recipe.recipeIngredient).map((s) => decodeEntities(s).trim());
    const lines = [
      `Name: ${asList(recipe.name).join(" ")}`,
      `Yield: ${asList(recipe.recipeYield).join(", ")}`,
      `Prep time: ${asList(recipe.prepTime).join("")}`,
      `Cook time: ${asList(recipe.cookTime).join("")}`,
      `Total time: ${asList(recipe.totalTime).join("")}`,
      "Ingredients:",
      ...ingredients.map((s) => `- ${s}`),
      "Method (every step, in order):",
      ...numberSteps(flat),
    ];
    if (isRecord(recipe.nutrition)) lines.push(`Nutrition: ${JSON.stringify(recipe.nutrition)}`);
    return { text: lines.join("\n"), steps };
  }
  return null;
}

export type ImageCandidate = {
  url: string;
  /**
   * Where the page offered it. "recipe" is the image the site declares for
   * the recipe itself (schema.org), the most reliable signal there is.
   */
  kind: "recipe" | "og" | "twitter" | "page";
  alt?: string;
};

const IMAGE_CANDIDATES_MAX = 12;
const PAGE_IMAGES_MAX = 8;
/** Smallest declared width/height worth offering as a dish photo. */
const PAGE_IMAGE_MIN_EDGE = 300;
const NOT_A_DISH_WORDS =
  "logos?|icons?|favicon|avatars?|gravatar|sprites?|badges?|pixel|spinner|placeholder|blank|" +
  "emojis?|author|profile|headshot|banner|ads?|advert|pinit|pinterest|share|social|ratings?|stars?";
/** Whole words in a URL path ("custard" is not "star"). */
const NOT_A_DISH_PATH = new RegExp(`(^|[/_.\\-])(${NOT_A_DISH_WORDS})([/_.\\-]|\\d|$)`, "i");
const NOT_A_DISH_ALT = new RegExp(`\\b(${NOT_A_DISH_WORDS})\\b`, "i");

function looksLikeChrome(src: string, alt: string | undefined): boolean {
  let path = src;
  try {
    path = new URL(src, "https://x.invalid").pathname;
  } catch {
    // keep the raw value
  }
  return NOT_A_DISH_PATH.test(path) || (!!alt && NOT_A_DISH_ALT.test(alt));
}

function absoluteUrl(raw: string, base: string): string | null {
  const value = decodeEntities(raw.trim());
  if (!value || value.startsWith("data:")) return null;
  try {
    const url = new URL(value, base);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (/\.svg(\?|$)/i.test(url.pathname)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function attr(tag: string, name: string): string | undefined {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return m ? (m[1] ?? m[2] ?? m[3]) : undefined;
}

/** schema.org `image` is a URL, an ImageObject, or a list of either. Widest first. */
function schemaImages(value: Json): string[] {
  const found: { url: string; width: number }[] = [];
  const visit = (v: Json) => {
    if (typeof v === "string") found.push({ url: v, width: 0 });
    else if (Array.isArray(v)) v.forEach(visit);
    else if (isRecord(v)) {
      const url = typeof v.url === "string" ? v.url : typeof v.contentUrl === "string" ? v.contentUrl : "";
      const width = Number(v.width) || 0;
      if (url) found.push({ url, width });
    }
  };
  visit(value);
  return found.sort((a, b) => b.width - a.width).map((f) => f.url);
}

/** Largest entry of a srcset, if any. */
function largestFromSrcset(srcset: string | undefined): string | undefined {
  if (!srcset) return undefined;
  let best: { url: string; size: number } | undefined;
  for (const part of srcset.split(",")) {
    const [url, descriptor = ""] = part.trim().split(/\s+/);
    if (!url) continue;
    const size = parseFloat(descriptor) || 0;
    if (!best || size > best.size) best = { url, size };
  }
  return best?.url;
}

/**
 * Images on the page that could be the photo of the finished dish, most
 * trustworthy first: the recipe's own schema.org image, then social share
 * images, then large images inside the article.
 */
export function extractImageCandidates(html: string, pageUrl: string): ImageCandidate[] {
  const out: ImageCandidate[] = [];
  const seen = new Set<string>();
  const add = (raw: string | undefined, kind: ImageCandidate["kind"], alt?: string) => {
    if (!raw || out.length >= IMAGE_CANDIDATES_MAX) return;
    const url = absoluteUrl(raw, pageUrl);
    if (!url || seen.has(url)) return;
    seen.add(url);
    const cleanAlt = alt ? decodeEntities(alt).replace(/\s+/g, " ").trim().slice(0, 120) : "";
    out.push(cleanAlt ? { url, kind, alt: cleanAlt } : { url, kind });
  };

  for (const recipe of recipeNodes(html)) {
    for (const url of schemaImages(recipe.image).slice(0, 3)) add(url, "recipe");
  }

  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const key = (attr(tag, "property") ?? attr(tag, "name") ?? "").toLowerCase();
    const content = attr(tag, "content");
    if (key === "og:image" || key === "og:image:secure_url" || key === "og:image:url") {
      add(content, "og");
    } else if (key === "twitter:image" || key === "twitter:image:src") {
      add(content, "twitter");
    }
  }

  const region = html.match(/<(main|article)\b[\s\S]*?<\/\1>/i)?.[0] ?? html;
  let pageImages = 0;
  for (const tag of region.match(/<img\b[^>]*>/gi) ?? []) {
    if (pageImages >= PAGE_IMAGES_MAX) break;
    const width = Number(attr(tag, "width")) || 0;
    const height = Number(attr(tag, "height")) || 0;
    if ((width && width < PAGE_IMAGE_MIN_EDGE) || (height && height < PAGE_IMAGE_MIN_EDGE)) continue;
    // Lazy-loading sites keep the real image in data-* attributes.
    const src =
      largestFromSrcset(attr(tag, "data-srcset") ?? attr(tag, "srcset")) ??
      attr(tag, "data-lazy-src") ??
      attr(tag, "data-src") ??
      attr(tag, "src");
    const alt = attr(tag, "alt");
    if (!src || looksLikeChrome(src, alt)) continue;
    const before = out.length;
    add(src, "page", alt);
    if (out.length > before) pageImages++;
  }

  return out;
}
