/**
 * Supermarket aisles for grouping the shopping list, in the order of a walk
 * round Sainsbury's Northwich. Ids are stored in household corrections, so
 * rename labels freely but keep ids stable.
 */
export const AISLES = [
  { id: "fruit-veg", label: "Fruit & veg" },
  { id: "meat-fish", label: "Meat & fish" },
  { id: "dairy", label: "Dairy & chilled" },
  { id: "cupboard", label: "Food cupboard" },
  { id: "drinks", label: "Drinks" },
  { id: "bakery", label: "Bakery & eggs" },
  { id: "alcohol", label: "Alcohol" },
  { id: "frozen", label: "Frozen" },
  { id: "household", label: "Household" },
  { id: "other", label: "Other" },
] as const;

export type BuiltInAisleId = (typeof AISLES)[number]["id"];
/** Aisles a household adds itself ("Pet", "World foods"…). */
export type CustomAisleId = `c-${string}`;
export type AisleId = BuiltInAisleId | CustomAisleId;
export type CustomAisle = {
  id: CustomAisleId;
  label: string;
  /** Phrases (in aisleKey form) that send matching items here. */
  keywords: string[];
};

export const MAX_CUSTOM_AISLES = 20;
export const MAX_AISLE_LABEL = 30;
export const MAX_AISLE_KEYWORDS = 30;
const MAX_KEYWORD_LENGTH = 40;

/** Walk order when the household hasn't set its own (built-in aisles only). */
export const DEFAULT_AISLE_ORDER: BuiltInAisleId[] = AISLES.map((aisle) => aisle.id);

/** Household corrections, keyed by aisleKey(name). */
export type AisleOverrides = Record<string, AisleId>;

const AISLE_IDS = new Set<string>(AISLES.map((aisle) => aisle.id));
const CUSTOM_ID = /^c-[a-z0-9]{4,24}$/;

export function isBuiltInAisleId(value: unknown): value is BuiltInAisleId {
  return typeof value === "string" && AISLE_IDS.has(value);
}

export function isCustomAisleId(value: unknown): value is CustomAisleId {
  return typeof value === "string" && CUSTOM_ID.test(value);
}

/** Well-formed id. Whether a custom aisle still exists is checked separately. */
export function isAisleId(value: unknown): value is AisleId {
  return isBuiltInAisleId(value) || isCustomAisleId(value);
}

export function newCustomAisleId(): CustomAisleId {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 12)
      : Math.random().toString(36).slice(2, 14).padEnd(12, "0");
  return `c-${random}`;
}

/** Collapse whitespace and cap the length; "" means unusable. */
export function cleanAisleLabel(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, MAX_AISLE_LABEL);
}

/** Normalise like item names, drop blanks and repeats, cap the count. */
export function cleanKeywords(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string") continue;
    const key = aisleKey(entry).slice(0, MAX_KEYWORD_LENGTH).trim();
    if (key && !out.includes(key)) out.push(key);
    if (out.length >= MAX_AISLE_KEYWORDS) break;
  }
  return out;
}

export function parseCustomAisles(value: unknown): CustomAisle[] {
  if (!Array.isArray(value)) return [];
  const out: CustomAisle[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue;
    const { id, label, keywords } = entry as {
      id?: unknown;
      label?: unknown;
      keywords?: unknown;
    };
    const clean = cleanAisleLabel(label);
    if (!isCustomAisleId(id) || !clean || out.some((a) => a.id === id)) continue;
    out.push({ id, label: clean, keywords: cleanKeywords(keywords) });
    if (out.length >= MAX_CUSTOM_AISLES) break;
  }
  return out;
}

/**
 * Phrases per aisle, written singular and lowercase. A plural "s"/"es" on the
 * last word is matched automatically. See classifyAisle for which match wins.
 */
const RULES: Record<Exclude<BuiltInAisleId, "other">, string[]> = {
  "fruit-veg": [
    "apple", "banana", "orange", "satsuma", "clementine", "lemon", "lime", "grape",
    "pear", "peach", "nectarine", "plum", "apricot", "mango", "pineapple", "melon",
    "watermelon", "kiwi", "strawberry", "strawberries", "blueberry", "blueberries",
    "raspberry", "raspberries", "blackberry", "blackberries", "berries", "cherry",
    "cherries", "pomegranate", "avocado", "fig", "rhubarb",
    "tomato", "cherry tomato", "plum tomato", "vine tomato", "potato", "sweet potato",
    "baking potato", "new potato", "onion", "red onion", "spring onion", "shallot",
    "garlic", "garlic clove", "ginger", "chilli", "chillies", "pepper", "bell pepper",
    "carrot", "parsnip", "swede", "turnip", "celery", "celeriac", "cucumber",
    "courgette", "aubergine", "butternut squash", "pumpkin", "broccoli", "cauliflower",
    "cabbage", "kale", "spinach", "lettuce", "baby gem", "iceberg", "rocket", "salad",
    "watercress", "leek", "salad leaves", "mushroom", "sugar snap pea", "mangetout", "green bean",
    "runner bean", "broad bean", "asparagus", "beetroot", "radish", "radishes",
    "corn on the cob", "fennel", "pak choi", "bok choy", "beansprout", "lemongrass",
    "coriander", "parsley", "basil", "mint", "chives", "thyme", "rosemary", "dill",
    "sage", "tarragon", "fresh herbs",
  ],
  bakery: [
    "bread", "loaf", "loaves", "sourdough", "baguette", "ciabatta", "focaccia", "roll",
    "bread roll", "burger bun", "bun", "hot dog roll", "bagel", "crumpet", "muffin",
    "croissant", "pitta", "naan", "wrap", "tortilla", "tortilla wrap", "flatbread",
    "brioche", "garlic bread", "scone", "teacake", "pain au chocolat", "cake",
    "doughnut", "crusty", "english muffin", "egg", "free range egg",
    // Home baking shares the bakery & eggs area at Sainsbury's Northwich.
    "flour", "plain flour", "self raising flour", "bread flour", "cornflour", "sugar",
    "caster sugar", "icing sugar", "brown sugar", "granulated sugar", "golden syrup",
    "treacle", "baking powder", "bicarbonate of soda", "bicarb", "yeast", "vanilla",
    "vanilla extract", "cocoa", "cocoa powder", "chocolate chip", "cooking chocolate",
    "ground almond", "desiccated coconut", "raisin", "sultana", "currant", "dried fruit",
    "mixed peel", "glace cherries", "suet", "marzipan", "icing", "fondant",
    "food colouring", "sprinkles", "cake case", "cupcake case", "gelatine",
    "custard powder",
  ],
  "meat-fish": [
    "chicken", "chicken breast", "chicken thigh", "chicken wing", "drumstick", "turkey",
    "beef", "mince", "steak", "sirloin", "brisket", "pork", "pork chop", "pork belly",
    "sausage", "chorizo", "bacon", "lardon", "ham", "gammon", "pancetta", "lamb", "duck",
    "salami", "prosciutto", "pepperoni", "meatball", "burger", "black pudding", "fish",
    "salmon", "cod", "haddock", "tuna steak", "prawn", "king prawn", "mackerel",
    "sea bass", "seabass", "basa", "trout", "mussel", "squid", "crab", "venison",
  ],
  dairy: [
    "milk", "semi skimmed", "skimmed milk", "whole milk", "oat milk", "almond milk",
    "soya milk", "buttermilk", "butter", "margarine", "spread", "cheese", "cheddar",
    "mozzarella", "parmesan", "feta", "halloumi", "goats cheese", "cream cheese",
    "soft cheese", "cottage cheese", "ricotta", "mascarpone", "paneer", "brie", "stilton",
    "cream", "double cream", "single cream", "whipping cream", "soured cream",
    "sour cream", "creme fraiche", "yoghurt", "yogurt", "custard", "fresh pasta",
    "gnocchi", "houmous", "hummus", "dip", "guacamole", "coleslaw", "tofu", "quorn",
    "pizza", "fresh soup", "ready meal", "pate",
  ],
  cupboard: [
    "rice", "pasta", "spaghetti", "penne", "rigatoni", "fusilli", "linguine",
    "tagliatelle", "lasagne", "macaroni", "orzo", "noodle", "egg noodle", "rice noodle",
    "couscous", "bulgur", "quinoa", "lentil", "chickpea", "kidney bean", "black bean",
    "butter bean", "cannellini", "baked bean", "tinned tomato", "chopped tomato",
    "plum tomatoes tinned", "passata", "tomato puree", "tomato paste", "sun dried tomato",
    "stock", "stock cube", "stock pot", "stock paste", "gravy", "jus", "coconut milk",
    "coconut cream", "honey", "maple syrup", "jam",
    "marmalade", "peanut butter", "chocolate spread", "cereal", "porridge", "oat",
    "granola", "muesli", "weetabix", "biscuit", "crisp", "chocolate", "milk chocolate",
    "sweets", "popcorn", "nut", "peanut", "cashew", "almond", "walnut", "pecan",
    "pine nut", "sesame seed", "seed", "oil",
    "olive oil", "vinegar", "cider vinegar", "red wine vinegar", "balsamic",
    "soy sauce", "ketjap manis", "worcester sauce", "worcestershire sauce", "sauce",
    "mint sauce", "sriracha", "ketchup", "mayonnaise", "mayo", "mustard", "chutney",
    "pickle", "relish", "harissa", "curry paste", "paste", "pesto", "sambal",
    "gochujang", "miso", "tahini", "pomegranate molasses", "salt", "black pepper",
    "white pepper", "ground pepper", "peppercorn", "spice", "spice mix", "spice blend",
    "seasoning", "herbs", "dried herbs", "mixed herbs", "italian style herbs",
    "dried oregano", "oregano", "dried thyme", "dried basil", "paprika", "cumin",
    "ground coriander", "coriander seed", "ground ginger", "turmeric", "garam masala",
    "curry powder", "chilli flakes", "chilli powder", "cinnamon", "nutmeg",
    "mustard seed", "bay leaves", "cajun", "fajita", "garlic puree", "garlic granules",
    "garlic powder", "ginger puree", "lemongrass puree", "puree", "panko", "breadcrumb",
    "tortilla chips", "taco shell", "cracker", "cream crackers", "rice cake", "tuna",
    "sardine", "sweetcorn", "olive", "caper", "jalapeno", "gherkin",
    "lemon juice", "lime juice", "tinned", "jar of", "jelly", "salad cream", "dressing",
  ],
  frozen: [
    "frozen", "ice cream", "ice", "pea", "petits pois", "chips", "oven chips",
    "fish fingers", "hash brown", "yorkshire pudding", "edamame", "ice lolly",
  ],
  drinks: [
    "water", "sparkling water", "juice", "orange juice", "apple juice", "squash",
    "cola", "coke", "lemonade", "tonic", "soda", "coffee", "tea", "tea bags",
    "smoothie", "hot chocolate", "energy drink", "kombucha",
  ],
  alcohol: [
    "beer", "lager", "ale", "stout", "cider", "wine", "red wine", "white wine",
    "rose wine", "prosecco", "champagne", "cava", "gin", "vodka", "whisky", "whiskey",
    "rum", "tequila", "brandy", "port", "sherry", "pimms", "baileys",
  ],
  household: [
    "toilet roll", "toilet paper", "kitchen roll", "washing up liquid",
    "dishwasher tablet", "laundry", "washing powder", "washing liquid",
    "fabric conditioner", "bin bag", "bin liner", "foil", "cling film", "baking paper",
    "sandwich bag", "freezer bag", "sponge", "bleach", "cleaner", "shampoo",
    "conditioner", "shower gel", "soap", "hand wash", "toothpaste", "toothbrush",
    "deodorant", "razor", "tissues", "nappies", "wipes", "plasters", "paracetamol",
    "ibuprofen", "batteries", "light bulb", "cat food", "dog food", "cat litter",
    "matches", "candle", "sun cream",
  ],
};

/** Lowercase, strip accents/punctuation and "for the …" / "with …" tails. */
export function aisleKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/\b(?:for|with) .*$/, " ")
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

type PhrasePattern = { length: number; anywhere: RegExp; atEnd: RegExp };
type CompiledRule = PhrasePattern & { aisle: BuiltInAisleId };

/** Whole words, with an optional plural "s"/"es" on the last one. */
function phrasePattern(phrase: string): PhrasePattern {
  const body = `(?:^| )${escapeRegExp(phrase)}(?:e?s)?`;
  return {
    length: phrase.length,
    anywhere: new RegExp(`${body}(?= |$)`),
    atEnd: new RegExp(`${body}$`),
  };
}

/**
 * A phrase that ends the name scores highest, since the last word says what
 * the thing is; otherwise longer phrases beat shorter ones. 0 = no match.
 */
function phraseScore(pattern: PhrasePattern, key: string): number {
  if (pattern.atEnd.test(key)) return 1000 + pattern.length;
  if (pattern.anywhere.test(key)) return pattern.length;
  return 0;
}

const COMPILED: CompiledRule[] = Object.entries(RULES).flatMap(([aisle, phrases]) =>
  phrases.map((phrase) => ({ aisle: aisle as BuiltInAisleId, ...phrasePattern(phrase) })),
);

const keywordPatterns = new Map<string, PhrasePattern>();

function keywordPattern(keyword: string): PhrasePattern {
  let pattern = keywordPatterns.get(keyword);
  if (!pattern) {
    pattern = phrasePattern(keyword);
    keywordPatterns.set(keyword, pattern);
  }
  return pattern;
}

/** The household aisle whose keywords best fit the name, scored like the built-ins. */
export function matchCustomAisle(
  name: string,
  custom: readonly CustomAisle[],
): CustomAisleId | null {
  if (!custom.length) return null;
  const key = aisleKey(name);
  if (!key) return null;
  let best: CustomAisleId | null = null;
  let bestScore = 0;
  for (const aisle of custom) {
    for (const keyword of aisle.keywords) {
      const score = phraseScore(keywordPattern(keyword), key);
      if (score > bestScore) {
        best = aisle.id;
        bestScore = score;
      }
    }
  }
  return best;
}

/** Guess without corrections: household keywords first, then the built-in rules. */
export function guessAisle(name: string, custom: readonly CustomAisle[]): AisleId {
  return matchCustomAisle(name, custom) ?? classifyAisle(name);
}

/**
 * Best guess from the name alone; "other" when nothing matches.
 *
 * A phrase that ends the name wins, since the last word says what the thing
 * is ("sweet chilli sauce" is a sauce, "chicken stock paste" a paste). Among
 * those, or if none ends it, the longest wins, so "coconut milk" beats "milk".
 */
export function classifyAisle(name: string): BuiltInAisleId {
  const key = aisleKey(name);
  if (!key) return "other";
  // "Frozen" anything goes to the freezers, whatever else the name says.
  if (/(?:^| )frozen(?= |$)/.test(key)) return "frozen";
  let best: BuiltInAisleId = "other";
  let bestScore = 0;
  for (const rule of COMPILED) {
    const score = phraseScore(rule, key);
    if (score > bestScore) {
      best = rule.aisle;
      bestScore = score;
    }
  }
  return best;
}

/**
 * A household correction for this exact name wins, unless it points at a
 * custom aisle that has since been deleted; then household keywords; then the
 * built-in rules.
 */
export function aisleFor(
  name: string,
  overrides: AisleOverrides,
  custom: readonly CustomAisle[],
): AisleId {
  const key = aisleKey(name);
  // "Organic carrots" are where the household said carrots are.
  const chosen = overrides[key] ?? overrides[key.replace(/^(?:organic|free range) /, "")];
  if (chosen && (isBuiltInAisleId(chosen) || custom.some((a) => a.id === chosen))) {
    return chosen;
  }
  return guessAisle(name, custom);
}

/**
 * Clean up a stored order: keep known ids once each, then slot in any aisle it
 * doesn't mention. A missing built-in (e.g. one added in a later release) goes
 * after its default neighbour; a missing custom aisle goes just before Other.
 */
export function normalizeAisleOrder(
  value: unknown,
  custom: readonly CustomAisle[] = [],
): AisleId[] {
  const known = (id: unknown): id is AisleId =>
    isBuiltInAisleId(id) || custom.some((a) => a.id === id);
  const order: AisleId[] = [];
  if (Array.isArray(value)) {
    for (const id of value) {
      if (known(id) && !order.includes(id)) order.push(id);
    }
  }
  DEFAULT_AISLE_ORDER.forEach((id, defaultIndex) => {
    if (order.includes(id)) return;
    const before = DEFAULT_AISLE_ORDER.slice(0, defaultIndex).reverse().find((d) => order.includes(d));
    order.splice(before ? order.indexOf(before) + 1 : 0, 0, id);
  });
  for (const aisle of custom) {
    if (order.includes(aisle.id)) continue;
    order.splice(order.indexOf("other"), 0, aisle.id);
  }
  return order;
}

/** Built-ins in their default order, custom aisles just before Other. */
export function defaultAisleOrder(custom: readonly CustomAisle[] = []): AisleId[] {
  return normalizeAisleOrder(null, custom);
}

export function isDefaultAisleOrder(
  order: readonly AisleId[],
  custom: readonly CustomAisle[] = [],
): boolean {
  return order.join() === defaultAisleOrder(custom).join();
}

export function aisleLabel(id: AisleId, custom: readonly CustomAisle[] = []): string {
  return (
    AISLES.find((aisle) => aisle.id === id)?.label ??
    custom.find((aisle) => aisle.id === id)?.label ??
    "Other"
  );
}
