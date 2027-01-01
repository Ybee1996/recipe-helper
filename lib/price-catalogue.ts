import type { BaseUnit, Pack, PricedIngredient, Quality } from "./basket";
import { PRICE_SHOPS, productCore, type PriceShop, type ShopProduct } from "./price-source";
import { meets, withQuality } from "./standards";

/**
 * How recipe ingredients map to supermarket products. Prices are never kept
 * here, apart from `guess`: a rough price for things the source doesn't list.
 */
interface Rule {
  key: string;
  /** Recipe names for it, matched with ingredientKey(). */
  names: string[];
  /** Must match the whole productCore() of a product. */
  want?: RegExp;
  unit: BaseUnit;
  /** Grams in one, for recipes and packs that count differently. */
  gramsEach?: number;
  /** Ignore packs smaller or larger than this (grams). */
  grams?: readonly [min: number, max: number];
  convert?: Readonly<Record<string, number>>;
  /** Recipe units in each item sold, e.g. cloves in a bulb. */
  perItem?: number;
  /** What one is called on the shopping list, e.g. "bulb". */
  sold?: string;
  /** Every pack is one tin, whichever weight the label gives. */
  tin?: boolean;
  /** Lasts for weeks once opened. */
  keeps?: boolean;
  /** A standard store-cupboard item, taken as already in. */
  staple?: boolean;
  guess?: { name: string; size: number; pence: number };
  /** Which standards make sense for it. */
  group?: "animal" | "veg";
}

const SPOONS = { tbsp: 15, tsp: 5, tablespoon: 15, teaspoon: 5 };
const TIN = { carton: 400, tin: 400, can: 400 };
/** Labels give either the full (400g) or the drained (240g) weight of a tin. */
const ONE_TIN = { unit: "each", tin: true, sold: "tin", gramsEach: 240, grams: [225, 450], keeps: true, convert: { carton: 1, tin: 1, can: 1 } } as const;
/** HelloFresh doesn't print sachet weights; these are typical ones. */
const PASTE = { ...SPOONS, sachet: 50 };
const SAUCE = { ...SPOONS, sachet: 32 };
const SPICE = { sachet: 6, pot: 6, tbsp: 7, tsp: 2.5, tablespoon: 7, teaspoon: 2.5 };
const BUNCH = { bunch: 1, bunche: 1, handful: 0.5, sprig: 0.1, tbsp: 0.2, tablespoon: 0.2 };

const herb = (key: string, names: string[] = []): Rule => ({
  key,
  names: [key, ...names],
  unit: "each",
  gramsEach: 30,
  convert: BUNCH,
  sold: "bunch",
  guess: { name: `${key} 30g, fresh`, size: 1, pence: 65 },
});
const staple = (key: string, names: string[] = []): Rule => ({
  key,
  names: [key, ...names],
  unit: "g",
  keeps: true,
  staple: true,
  convert: { ...SPOONS, sachet: 10, knob: 15, pinch: 1, cube: 10 },
});
/** Spice blends HelloFresh makes itself: the nearest jar or packet. */
const blend = (key: string, names: string[], near: string, pence = 130, want?: RegExp): Rule => ({
  key,
  names: [key, ...names],
  unit: "g",
  keeps: true,
  convert: SPICE,
  ...(want ? { want } : {}),
  guess: { name: near, size: 40, pence },
});

const inGroup = (group: Rule["group"], rules: Rule[]): Rule[] => rules.map((rule) => ({ ...rule, group }));

/** Meat and eggs sold as free range. Beef and dairy rarely say either way. */
const FREE_RANGE = new Set([
  "Chicken breast", "Chicken thigh", "Turkey mince", "Pork mince", "Pork sausages", "Bacon", "Eggs",
]);

const RULES: Rule[] = [
  // Store cupboard, taken as already in.
  staple("Butter", ["unsalted butter", "salted butter"]),
  staple("Oil", ["cooking oil"]),
  staple("Olive oil", ["extra virgin olive oil"]),
  staple("Vegetable oil"),
  staple("Sunflower oil"),
  staple("Rapeseed oil"),
  staple("Sesame oil", ["toasted sesame oil"]),
  staple("Coconut oil"),
  staple("Salt", ["sea salt", "table salt", "sea salt flakes"]),
  staple("Garlic salt"),
  staple("Salt and pepper", ["salt & pepper"]),
  staple("Black pepper", ["pepper", "ground black pepper", "peppercorn", "black peppercorn"]),
  staple("White pepper", ["ground white pepper"]),
  staple("Sugar", ["granulated sugar", "white sugar"]),
  staple("Caster sugar", ["golden caster sugar"]),
  staple("Brown sugar", ["light brown sugar", "soft brown sugar", "light soft brown sugar", "dark brown sugar", "demerara sugar"]),
  staple("Icing sugar"),
  staple("Plain flour", ["flour", "all purpose flour"]),
  staple("Self-raising flour", ["self raising flour"]),
  staple("Cornflour", ["corn flour", "cornstarch"]),
  staple("Baking powder"),
  staple("Bicarbonate of soda", ["baking soda"]),
  staple("Vinegar", ["malt vinegar"]),
  staple("Balsamic vinegar"),
  staple("Cider vinegar", ["apple cider vinegar"]),
  staple("Red wine vinegar", ["red wine vinegar dressing"]),
  staple("White wine vinegar"),
  staple("Rice vinegar", ["rice wine vinegar"]),
  staple("Stock", ["stock cube", "stock pot"]),
  staple("Beef stock", ["beef stock paste", "beef stock cube", "beef stock pot"]),
  staple("Chicken stock", ["chicken stock paste", "chicken stock cube", "chicken stock pot"]),
  staple("Vegetable stock", ["vegetable stock paste", "vegetable stock cube", "vegetable stock pot"]),
  staple("Red wine stock", ["red wine stock paste", "red wine jus paste"]),
  staple("Mixed herbs, dried", ["mixed herbs", "dried mixed herbs", "italian style herbs", "italian herbs", "italian seasoning"]),
  staple("Oregano, dried", ["dried oregano", "oregano"]),
  staple("Thyme, dried", ["dried thyme"]),
  staple("Basil, dried", ["dried basil"]),
  staple("Parsley, dried", ["dried parsley"]),
  staple("Rosemary, dried", ["dried rosemary"]),
  staple("Sage, dried", ["dried sage"]),
  staple("Mint, dried", ["dried mint"]),
  staple("Bay leaves", ["bay leaf", "bay leave"]),
  staple("Paprika", ["sweet paprika"]),
  staple("Smoked paprika", ["sweet smoked paprika"]),
  staple("Ground cumin", ["cumin"]),
  staple("Cumin seeds"),
  staple("Ground coriander"),
  staple("Turmeric", ["ground turmeric"]),
  staple("Garam masala"),
  staple("Curry powder", ["zanzibar style curry powder"]),
  staple("Chilli powder", ["mild chilli powder", "hot chilli powder"]),
  staple("Chilli flakes", ["dried chilli flakes"]),
  staple("Cinnamon", ["ground cinnamon"]),
  staple("Ground ginger"),
  staple("Nutmeg", ["ground nutmeg"]),
  staple("Cayenne pepper", ["cayenne"]),
  staple("Garlic powder", ["garlic granules"]),
  staple("Onion powder", ["onion granules"]),
  staple("Chinese five spice", ["five spice"]),
  staple("Mustard seeds"),
  staple("Ketchup", ["tomato ketchup"]),
  staple("Mayonnaise", ["mayo"]),
  staple("Mustard", ["english mustard", "mustard powder"]),
  staple("Dijon mustard"),
  staple("Wholegrain mustard"),
  staple("Honey", ["clear honey", "runny honey"]),
  staple("Soy sauce", ["light soy sauce", "dark soy sauce"]),
  staple("Worcester sauce", ["worcestershire sauce"]),
  staple("Tomato puree", ["tomato purée", "tomato paste"]),

  // Meat
  ...inGroup("animal", [
  { key: "Beef mince", names: ["beef mince", "minced beef", "lean beef mince", "ground beef"], want: /beef mince/, unit: "g", grams: [250, 1100] },
  { key: "Pork mince", names: ["pork mince", "minced pork"], want: /(?:lean )?pork (?:lean )?mince/, unit: "g", grams: [250, 1100] },
  { key: "Turkey mince", names: ["turkey mince"], want: /turkey (?:thigh |breast )?mince/, unit: "g" },
  { key: "Beef steak", names: ["beef steak strip", "beef steak", "steak", "sirloin steak", "rump steak"], want: /(?:day matured )?(?:beef )?(?:thick cut )?(?:rump|sirloin|frying) steaks?(?: day matured)?|beef steak/, unit: "g", gramsEach: 200, guess: { name: "Rump steak 225g", size: 225, pence: 450 } },
  { key: "Chicken breast", names: ["chicken breast", "diced chicken breast", "chicken breast skin-on", "chicken breast fillet", "skinless chicken breast", "chicken breast strip"], want: /(?:diced )?(?:skinless )?chicken breasts?(?: fillets?)?|chicken breast mini fillets/, unit: "g", gramsEach: 150, grams: [250, 1100] },
  { key: "Chicken thigh", names: ["diced chicken thigh", "chicken thigh", "chicken thigh fillet", "boneless chicken thigh", "skinless boneless chicken thigh"], want: /chicken thigh fillets?(?: skinless & boneless)?/, unit: "g", gramsEach: 90, grams: [250, 1100] },
  { key: "Pork sausages", names: ["pork sausage", "sausage", "honey mustard sausage", "pork and oregano sausage meat", "sausage meat", "sausagemeat"], want: /(?:thick |butchers select )?pork sausages/, unit: "g", gramsEach: 57, grams: [300, 1000] },
  { key: "Bacon", names: ["bacon", "streaky bacon", "streaky bacon rasher", "smoked streaky bacon", "back bacon", "bacon rasher", "bacon lardon", "lardon", "pancetta"], want: /(?:oakhurst )?(?:smoked |unsmoked )?(?:streaky |back )?bacon(?: rashers?)?(?: unsmoked)?|(?:oakhurst )?(?:smoked |unsmoked |dry cure )?(?:bacon )?lardons/, grams: [100, 600], unit: "g", gramsEach: 20, convert: { rasher: 20 } },
  { key: "Chorizo", names: ["chorizo", "diced chorizo", "chorizo sausage", "cooking chorizo"], want: /(?:diced chorizo|(?:spicy )?chorizo ring(?: mild)?)/, unit: "g", grams: [80, 400], keeps: true },
  ]),

  // Fish
  { key: "Cod", names: ["cod fillet", "cod", "cod loin", "white fish fillet", "haddock fillet"], want: /(?:skinless |boneless |& )*cod (?:fillets?|loins?)(?: pieces)?/, unit: "g", gramsEach: 120 },
  { key: "Salmon", names: ["salmon fillet", "salmon"], want: /(?:skinless |boneless |& )*salmon fillets?/, grams: [200, 1000], unit: "g", gramsEach: 120, guess: { name: "2 salmon fillets 240g", size: 240, pence: 480 } },
  { key: "King prawns", names: ["king prawn", "prawn", "raw king prawn"], want: /(?:raw )?(?:peeled )?king prawns/, unit: "g" },

  // Fruit and veg
  ...inGroup("veg", [
  { key: "Onion", names: ["onion", "brown onion", "white onion", "yellow onion"], want: /(?:brown )?onions/, unit: "each", gramsEach: 150 },
  { key: "Red onion", names: ["red onion"], want: /red onions/, unit: "each", gramsEach: 150 },
  { key: "Shallot", names: ["echalion shallot", "shallot", "banana shallot"], want: /(?:echalion |banana )?shallots/, unit: "each", gramsEach: 50, guess: { name: "Shallots 300g", size: 6, pence: 110 } },
  { key: "Spring onion", names: ["spring onion", "salad onion", "scallion"], want: /(?:bunched |trimmed )?(?:spring|salad) onions?(?: bunch(?:ed)?)?/, unit: "each", gramsEach: 13, convert: { bunch: 8 } },
  { key: "Garlic", names: ["garlic clove", "garlic", "clove of garlic", "clove garlic"], want: /garlic/, unit: "each", perItem: 10, sold: "bulb", convert: { clove: 1, bulb: 10 } },
  { key: "Ginger", names: ["ginger", "root ginger", "ginger puree", "ginger purée", "ginger, garlic & lemongrass puree", "piece ginger"], want: /(?:root )?ginger/, unit: "g", gramsEach: 30, convert: { ...SPOONS, sachet: 15, piece: 30, thumb: 30, cm: 6 }, grams: [20, 400] },
  { key: "Carrots", names: ["carrot"], want: /carrots/, unit: "each", gramsEach: 100 },
  { key: "Potatoes", names: ["potato", "white potato", "maris piper potato"], want: /(?:white |red |maris piper |all rounder )?potatoes/, unit: "g", gramsEach: 180, grams: [500, 2600] },
  { key: "Baking potatoes", names: ["baking potato", "jacket potato"], want: /baking potatoes/, unit: "each", gramsEach: 250 },
  { key: "New potatoes", names: ["salad potato", "new potato", "baby potato"], want: /(?:baby|new|salad|miniature|mini|charlotte)(?: salad)? potatoes/, unit: "g", grams: [300, 1600] },
  { key: "Sweet potato", names: ["sweet potato", "diced sweet potato"], want: /sweet potatoes/, unit: "g", gramsEach: 250 },
  { key: "Butternut squash", names: ["diced butternut squash", "butternut squash"], want: /(?:diced )?butternut(?: squash)?/, unit: "g", gramsEach: 900 },
  { key: "Mixed peppers", names: ["bell pepper", "red pepper", "yellow pepper", "orange pepper", "mixed pepper", "red bell pepper"], want: /(?:mixed |red |yellow |orange )?peppers?|(?:sweet )peppers/, unit: "each", gramsEach: 160 },
  { key: "Green pepper", names: ["green pepper", "green bell pepper"], want: /(?:green |mixed )?peppers?/, unit: "each", gramsEach: 160 },
  { key: "Chilli", names: ["red chilli", "green chilli", "chilli", "red chilli pepper", "fresh chilli"], want: /(?:red |green )?(?:chillies|chilli peppers)/, unit: "each", gramsEach: 15, guess: { name: "Chillies 60g", size: 4, pence: 65 } },
  { key: "Courgette", names: ["courgette", "zucchini"], want: /courgettes/, unit: "each", gramsEach: 200 },
  { key: "Aubergine", names: ["aubergine"], want: /aubergines?/, unit: "each", gramsEach: 300 },
  { key: "Broccoli", names: ["broccoli", "broccoli floret"], want: /broccoli/, unit: "g", gramsEach: 350 },
  { key: "Tenderstem broccoli", names: ["tenderstem broccoli", "tenderstem® broccoli", "tenderstem"], want: /(?:trimmed )?tenderstem broccoli(?: spears| tips)?/, unit: "g" },
  { key: "Cauliflower", names: ["cauliflower floret", "cauliflower"], want: /cauliflower(?: florets|s)?/, unit: "g", gramsEach: 600 },
  { key: "Green beans", names: ["green bean", "fine green bean"], want: /green beans/, unit: "g" },
  { key: "Mangetout", names: ["mangetout", "mangetout pea", "sugar snap pea", "sugar snap"], want: /mangetout|sugar ?snap peas|sugar snaps/, unit: "g", guess: { name: "Mangetout or sugar snaps 160g", size: 160, pence: 125 } },
  { key: "Asparagus", names: ["asparagus", "asparagus bundle", "asparagus spear"], want: /asparagus(?: spears| bundles?| tips)?/, unit: "g" },
  { key: "Mushrooms", names: ["sliced mushroom", "mushroom", "chestnut mushroom", "button mushroom"], want: /(?:sliced |white |closed cup |button |chestnut )*mushrooms/, unit: "g" },
  { key: "Spinach", names: ["baby spinach", "spinach", "baby leaf spinach"], want: /(?:baby |young )?(?:leaf )?spinach/, unit: "g", grams: [80, 500] },
  { key: "Cavolo nero", names: ["chopped cavolo nero", "cavolo nero", "kale"], want: /cavolo nero|(?:curly )?kale/, unit: "g", guess: { name: "Cavolo nero 200g", size: 200, pence: 125 } },
  { key: "Pak choi", names: ["pak choi", "bok choy"], want: /pak choi/, unit: "each", guess: { name: "Pak choi, 2 pack", size: 2, pence: 120 } },
  { key: "Cabbage", names: ["cabbage", "white cabbage", "savoy cabbage", "red cabbage", "sweetheart cabbage"], want: /(?:white |savoy |sweetheart |red )?cabbage/, unit: "g", gramsEach: 700, guess: { name: "Cabbage", size: 700, pence: 85 } },
  { key: "Coleslaw mix", names: ["coleslaw mix"], want: /crunchy coleslaw mix/, unit: "g", guess: { name: "Coleslaw mix 300g", size: 300, pence: 110 } },
  { key: "Little gem lettuce", names: ["baby gem lettuce", "little gem lettuce", "little gem", "lettuce"], want: /(?:little|sweet) gem lettuce/, unit: "each", gramsEach: 130, guess: { name: "Little gem lettuce, 2 pack", size: 2, pence: 85 } },
  { key: "Rocket", names: ["rocket", "wild rocket"], want: /(?:wild )?rocket/, unit: "g" },
  { key: "Cucumber", names: ["cucumber"], want: /(?:whole )?cucumbers?/, unit: "each", guess: { name: "Cucumber", size: 1, pence: 89 } },
  { key: "Tomatoes", names: ["tomato", "vine tomato", "salad tomato"], want: /(?:classic round |salad |classic vine |vine )?tomatoes/, unit: "each", gramsEach: 85 },
  { key: "Baby plum tomatoes", names: ["baby plum tomato", "cherry tomato", "baby tomato"], want: /(?:baby plum|cherry) tomatoes/, unit: "g", gramsEach: 12 },
  { key: "Lemon", names: ["lemon", "lemon juice", "juice lemon"], want: /lemons/, unit: "each", convert: { tbsp: 0.35, tsp: 0.12 } },
  { key: "Lime", names: ["lime", "lime juice", "juice lime"], want: /limes/, unit: "each", convert: { tbsp: 0.5, tsp: 0.17 } },
  { key: "Apple", names: ["apple"], want: /(?:best of |mini |golden delicious )?apples/, unit: "each", gramsEach: 130 },
  { key: "Peas", names: ["pea", "frozen pea", "garden pea", "petit pois"], want: /(?:frozen )?(?:garden )?peas/, unit: "g", grams: [400, 2100], keeps: true },
  herb("Coriander", ["coriander leaf"]),
  herb("Flat leaf parsley", ["parsley", "flat-leaf parsley", "curly parsley"]),
  herb("Mint", ["mint leaf"]),
  herb("Chives", ["chive"]),
  herb("Sage"),
  herb("Tarragon"),
  herb("Basil", ["basil leaf"]),
  herb("Thyme", ["thyme sprig"]),
  herb("Rosemary", ["rosemary sprig"]),
  ]),

  // Dairy
  ...inGroup("animal", [
  { key: "Mature cheddar", names: ["mature cheddar cheese", "cheddar cheese", "cheddar", "mature cheddar", "grated cheddar"], want: /(?:grated )?mature (?:white )?(?:grated )?cheddar(?: cheese)?/, unit: "g", grams: [200, 900] },
  { key: "Parmesan-style cheese", names: ["grated hard italian style cheese", "parmesan", "parmesan cheese", "grated parmesan", "parmigiano reggiano", "grana padano"], want: /(?:grated )?(?:grana padano|parmigiano reggiano)(?: cheese| wedge| grated| pdo| dop cheese strength)*/, unit: "g", keeps: true, convert: { tbsp: 7 } },
  { key: "Feta-style cheese", names: ["greek style salad cheese", "feta", "feta cheese"], want: /greek (?:style salad cheese|feta(?: cheese)?)/, unit: "g" },
  { key: "Mozzarella", names: ["mozzarella", "mozzarella cheese", "mozzarella ball"], want: /(?:lighter )?mozzarella(?: cheese)?(?: strength)?/, unit: "g", guess: { name: "Mozzarella 125g", size: 125, pence: 85 } },
  { key: "Paneer", names: ["paneer"], want: /paneer(?: cheese)?/, unit: "g", convert: { pack: 225 }, guess: { name: "Paneer 225g", size: 225, pence: 230 } },
  { key: "Creme fraiche", names: ["creme fraiche", "crème fraîche"], want: /(?:lighter |less fat )?creme fraiche/, unit: "g" },
  { key: "Soured cream", names: ["soured cream", "sour cream"], want: /(?:yeo valley |piatnica )?soured cream/, unit: "g" },
  { key: "Double cream", names: ["double cream", "heavy cream"], want: /double cream/, unit: "g", convert: SPOONS },
  { key: "Natural yoghurt", names: ["low fat natural yoghurt", "natural yoghurt", "natural yogurt", "greek style natural yoghurt", "greek yoghurt", "greek yogurt", "plain yogurt", "plain yoghurt"], want: /(?:fat free |low fat )?natural yog(?:h)?urt|greek style (?:natural )?yog(?:h)?urt/, unit: "g", convert: SPOONS, grams: [200, 1100] },
  { key: "Eggs", names: ["egg", "free range egg"], want: /(?:mixed (?:weight|sized?) |barn |merevale |white |fr )*eggs/, unit: "each", guess: { name: "6 eggs", size: 6, pence: 165 } },
  { key: "Milk", names: ["milk", "semi skimmed milk", "whole milk"], want: /semi skimmed milk(?: pints?)?/, unit: "g", convert: SPOONS, guess: { name: "Milk, 2 pints", size: 1136, pence: 120 } },
  ]),

  // Rice, pasta, bread
  { key: "Basmati rice", names: ["basmati rice", "rice", "long grain rice", "white rice"], want: /(?:salaam |laila |tilda pure )?basmati rice/, unit: "g", keeps: true, grams: [400, 2100] },
  { key: "Jasmine rice", names: ["jasmine rice"], want: /(?:tilda fragrant )?jasmine rice/, unit: "g", keeps: true, grams: [400, 2100] },
  { key: "Risotto rice", names: ["risotto rice", "arborio rice"], want: /(?:arborio |carnaroli )?risotto rice/, unit: "g", keeps: true },
  { key: "Penne", names: ["penne pasta", "penne", "pasta"], want: /penne(?: rigate)?(?: pasta)?(?: quills)?/, unit: "g", keeps: true, grams: [400, 3000] },
  { key: "Rigatoni", names: ["rigatoni pasta", "rigatoni"], want: /(?:napolina )?rigatoni(?: tubes)?(?: pasta)?/, unit: "g", keeps: true },
  { key: "Linguine", names: ["linguine", "linguine pasta"], want: /(?:napolina |de cecco )?linguine(?: pasta)?/, unit: "g", keeps: true },
  { key: "Spaghetti", names: ["spaghetti", "spaghetti pasta"], want: /(?:quick cook )?spaghetti(?: pasta)?/, unit: "g", keeps: true, grams: [400, 3000] },
  { key: "Tagliatelle", names: ["tagliatelle", "tagliatelle pasta"], want: /tagliatelle(?: pasta)?/, unit: "g", keeps: true },
  { key: "Egg noodles", names: ["egg noodle nest", "egg noodle", "noodle", "medium egg noodle"], want: /(?:blue dragon )?egg noodles(?: medium)?/, unit: "g", gramsEach: 62, convert: { nest: 62 }, keeps: true },
  { key: "Couscous", names: ["couscous"], want: /cous ?cous/, unit: "g", keeps: true },
  { key: "Bulgur wheat", names: ["bulgur wheat", "bulgur"], want: /bulg[ua]r wheat/, unit: "g", keeps: true, guess: { name: "Bulgur wheat 500g", size: 500, pence: 150 } },
  { key: "Breadcrumbs", names: ["panko breadcrumb", "breadcrumb"], want: /(?:natural |golden |white |i sushi panko |paxo natural )?breadcrumbs/, unit: "g", keeps: true, convert: { tbsp: 7 } },
  { key: "Ciabatta", names: ["ciabatta", "ciabatta roll"], want: /(?:stonebaked )?ciabatta rolls?/, unit: "each", gramsEach: 80 },
  { key: "Burger buns", names: ["glazed burger bun", "burger bun", "brioche bun", "brioche burger bun"], want: /(?:sliced |seeded |brioche |american seeded )*burger buns?(?: rolls)?/, unit: "each" },
  { key: "Naan", names: ["plain naan", "naan", "naan bread"], want: /(?:tandoori |indian )?plain naans?(?: bread)?/, unit: "each", gramsEach: 130 },
  { key: "Tortilla wraps", names: ["plain taco tortilla", "tortilla", "tortilla wrap", "flour tortilla", "wrap"], want: /(?:plain |white |mini )*(?:flour )?tortillas?(?: wraps)?/, unit: "each", gramsEach: 45 },

  // Tins and jars
  { key: "Chopped tomatoes", names: ["finely chopped tomato", "chopped tomato", "finely chopped tomatoes with basil", "finely chopped tomatoes with onion and garlic", "tinned tomato", "tin chopped tomato", "plum tomato"], want: /(?:finely )?chopped tomatoes(?: can| in juice)?/, unit: "g", convert: TIN, keeps: true },
  { key: "Passata", names: ["tomato passata", "passata"], want: /(?:tomato )?passata/, unit: "g", convert: { carton: 200, jar: 500 } },
  { key: "Chickpeas", names: ["chickpea", "tin chickpea"], want: /(?:ktc )?chick ?peas/, ...ONE_TIN },
  { key: "Kidney beans", names: ["red kidney bean", "kidney bean"], want: /(?:ktc )?red kidney beans/, ...ONE_TIN },
  { key: "Black beans", names: ["black bean"], want: /black beans/, ...ONE_TIN, guess: { name: "Black beans 400g", size: 1, pence: 60 } },
  { key: "Lentils, tinned", names: ["brown lentil", "green lentil", "lentil"], want: /(?:green |napolina )?lentils/, ...ONE_TIN, guess: { name: "Lentils 390g", size: 1, pence: 80 } },
  { key: "Red lentils", names: ["red split lentil", "red lentil"], want: /(?:dried |laila )?red (?:split )?lentils/, unit: "g", keeps: true },
  { key: "Coconut milk", names: ["coconut milk"], want: /(?:ktc |reduced fat )?coconut milk(?: light)?/, unit: "g", convert: TIN, keeps: true, grams: [150, 1000] },
  { key: "Mango chutney", names: ["mango chutney"], want: /(?:sweet |sharwood s |geeta s )?mango chutney/, unit: "g", convert: SAUCE, keeps: true },
  { key: "Onion chutney", names: ["onion marmalade", "onion chutney", "caramelised onion chutney"], want: /(?:caramelised )?(?:red )?onion chutney/, unit: "g", convert: SAUCE, keeps: true },
  { key: "Green pesto", names: ["pesto", "green pesto"], want: /(?:classic )?(?:green|basil) pesto/, unit: "g", convert: SPOONS },
  { key: "Korma paste", names: ["korma style paste", "korma curry paste", "korma paste"], want: /(?:aromatic |patak'?s? |indian )*korma (?:curry|spice) paste/, unit: "g", convert: PASTE, guess: { name: "Korma curry paste 180g", size: 180, pence: 175 } },
  { key: "Rogan josh paste", names: ["rogan josh paste", "rogan josh curry paste", "curry paste"], want: /(?:pataks? |patak s |indian )*rogan josh curry paste|(?:fragrant tikka|hot madras|spicy balti) curry paste/, unit: "g", convert: PASTE },
  { key: "Tagine paste", names: ["tagine paste"], unit: "g", convert: PASTE, guess: { name: "Tagine paste 180g", size: 180, pence: 225 } },
  { key: "Harissa paste", names: ["harissa paste", "harissa"], unit: "g", convert: PASTE, keeps: true, guess: { name: "Harissa paste 90g", size: 90, pence: 170 } },
  { key: "Chipotle paste", names: ["chipotle paste"], unit: "g", convert: { ...SPOONS, sachet: 20 }, keeps: true, guess: { name: "Chipotle paste 90g", size: 90, pence: 170 } },
  { key: "Sun-dried tomato paste", names: ["sun-dried tomato paste", "sun dried tomato paste"], unit: "g", convert: { ...SPOONS, sachet: 25 }, keeps: true, guess: { name: "Sun-dried tomato paste 200g", size: 200, pence: 180 } },
  { key: "Sambal", names: ["sambal", "sambal oelek"], unit: "g", convert: SAUCE, keeps: true, guess: { name: "Sambal oelek 200g", size: 200, pence: 220 } },
  { key: "Sriracha", names: ["sriracha", "sriracha sauce"], want: /(?:thai dragon |flying goose )?sriracha(?: hot)?(?: chilli)?(?: sauce)?/, unit: "g", convert: SAUCE, keeps: true },
  { key: "Sweet chilli sauce", names: ["sweet chilli sauce"], want: /(?:amoy |heinz |blue dragon |thai )?sweet chilli(?: dipping)? sauce/, unit: "g", convert: SAUCE, keeps: true },
  { key: "BBQ sauce", names: ["bbq sauce", "barbecue sauce"], want: /(?:bbq|barbecue) sauce/, unit: "g", convert: SAUCE, keeps: true, guess: { name: "BBQ sauce 450g", size: 450, pence: 120 } },
  { key: "Hoisin sauce", names: ["hoisin sauce"], want: /hoisin(?: dipping)? sauce/, unit: "g", convert: SAUCE, keeps: true },
  { key: "Teriyaki sauce", names: ["teriyaki sauce"], want: /teriyaki (?:stir ?fry )?sauce/, unit: "g", convert: SAUCE },
  { key: "Black bean sauce", names: ["black bean sauce"], want: /black bean (?:stir ?fry |cooking )?sauce/, unit: "g", convert: PASTE },
  { key: "Bulgogi sauce", names: ["bulgogi sauce"], unit: "g", convert: PASTE, guess: { name: "Korean BBQ (bulgogi) sauce 150g", size: 150, pence: 180 } },
  { key: "Ketjap manis", names: ["ketjap manis", "kecap manis", "sweet soy sauce"], want: /ketjap manis/, unit: "g", convert: { ...SPOONS, sachet: 15 }, keeps: true, guess: { name: "Ketjap manis 250ml", size: 250, pence: 220 } },
  { key: "Redcurrant jelly", names: ["redcurrant jelly"], unit: "g", convert: SAUCE, keeps: true, guess: { name: "Redcurrant jelly 200g", size: 200, pence: 130 } },
  { key: "Pomegranate molasses", names: ["pomegranate molasses"], unit: "g", convert: { ...SPOONS, sachet: 15 }, keeps: true, guess: { name: "Pomegranate molasses 200ml", size: 200, pence: 270 } },

  // Nuts, seeds, dried fruit
  { key: "Salted peanuts", names: ["salted peanut", "peanut", "roasted peanut"], want: /(?:roasted & )?(?:salted )(?:roasted )?peanuts/, unit: "g", keeps: true, convert: SPOONS },
  { key: "Cashew nuts", names: ["cashew nut", "cashew"], want: /(?:natco |fudco )?cashews?(?: nuts| pieces| kernels)?/, unit: "g", keeps: true },
  { key: "Flaked almonds", names: ["flaked almond", "almond", "toasted flaked almond"], want: /flaked almonds/, unit: "g", keeps: true, convert: SPOONS },
  { key: "Walnuts", names: ["walnut", "walnut half"], want: /walnuts?(?: pieces| halves)?/, unit: "g", keeps: true },
  { key: "Dried apricots", names: ["dried apricot"], want: /(?:dried |soft |ready to eat )apricots/, unit: "g", keeps: true },
  { key: "Sesame seeds", names: ["roasted white sesame seed", "sesame seed", "toasted sesame seed"], unit: "g", keeps: true, convert: SPOONS, guess: { name: "Sesame seeds 100g", size: 100, pence: 110 } },

  // HelloFresh's own blends
  blend("Mexican seasoning", ["mexican style spice mix", "fajita seasoning", "taco seasoning"], "Fajita or taco seasoning 40g", 80, /(?:schwartz )?(?:fajita|taco) seasoning/),
  blend("Indian spice mix", ["north indian style spice mix"], "Tikka or tandoori spice mix 40g"),
  blend("Cajun seasoning", ["cajun spice mix", "cajun blackening", "cajun"], "Cajun seasoning 40g", 130, /cajun (?:chicken )?seasoning/),
  blend("Jerk seasoning", ["caribbean style jerk", "jerk"], "Jerk seasoning 40g", 130, /(?:dunns river )?jerk seasoning/),
  blend("Peri peri seasoning", ["peri peri"], "Peri peri seasoning 40g", 130, /peri peri seasoning/),
  blend("Thai seasoning", ["thai style spice blend"], "Thai 7 spice 40g"),
  blend("Indonesian spice mix", ["indonesian style spice mix"], "Nasi goreng or satay spice mix 40g", 150),
  blend("Middle Eastern spice mix", ["baharat spice mix", "baharat", "chermoula spice mix", "ras el hanout"], "Ras el hanout or baharat 40g", 170),
  blend("Colombo curry powder", ["poudre de colombo"], "Mild curry powder 40g"),
];

/** Words that don't change what to buy. */
const LOOSE =
  /\b(?:fresh|freshly|large|medium|small|medium-sized|finely|roughly|thinly|ripe|organic|free range|free-range|good quality|of|a|an)\b/g;

/** The form two spellings of one ingredient share. */
export function ingredientKey(name: string): string {
  const plain = name
    .toLowerCase()
    .replace(/[®™]/g, "")
    .replace(/\(.*?\)/g, " ")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
  const words = plain.replace(LOOSE, " ").replace(/\s+/g, " ").trim() || plain;
  return words
    .replace(/(potato|tomato)es\b/g, "$1")
    .replace(/leaves\b/g, "leaf")
    .replace(/chillies\b/g, "chilli")
    .replace(/halves\b/g, "half")
    .replace(/([a-z]{2}[^s\W])s\b/g, "$1");
}

const RULE_BY_NAME = new Map<string, Rule>();
for (const rule of RULES) {
  for (const name of [rule.key, ...rule.names]) RULE_BY_NAME.set(ingredientKey(name), rule);
}

const found = new Map<string, Rule | undefined>();

function ruleFor(name: string): Rule | undefined {
  if (!found.has(name)) found.set(name, findRule(name));
  return found.get(name);
}

function findRule(name: string): Rule | undefined {
  return (
    RULE_BY_NAME.get(ingredientKey(name)) ??
    // "onion, finely chopped"
    RULE_BY_NAME.get(ingredientKey(name.split(",")[0])) ??
    RULE_BY_NAME.get(ingredientKey(name.split(/ (?:for|to serve|or)\b/i)[0]))
  );
}

/** What to call an ingredient so that different recipes' names for it merge. */
export function catalogueKey(name: string): string {
  return ruleFor(name)?.key ?? name.trim();
}

const FREE = new Set(["water", "boiled water", "boiling water", "cold water", "hot water", "pasta water", "ice"]);

export function isTapWater(name: string): boolean {
  return FREE.has(ingredientKey(name.split(/ for\b/i)[0]));
}

/** Store cupboard: taken as already in unless someone says otherwise. */
export function isStaple(name: string): boolean {
  return Boolean(ruleFor(name)?.staple);
}

function packSize(product: ShopProduct, rule: Rule): number | null {
  if (rule.grams && product.grams) {
    const [min, max] = rule.grams;
    if (product.grams < min || product.grams > max) return null;
  }
  if (rule.tin) return product.grams ? 1 : null;
  if (rule.unit === "each") {
    if (product.count) return product.count * (rule.perItem ?? 1);
    if (!product.grams && rule.convert?.bunch && /\bbunch/i.test(product.name)) return rule.convert.bunch;
    if (product.grams && rule.gramsEach) return Math.max(1, Math.round(product.grams / rule.gramsEach));
    return product.grams ? null : (rule.perItem ?? 1);
  }
  if (product.grams) return product.grams;
  return rule.gramsEach ? (product.count ?? 1) * rule.gramsEach : null;
}

/** Loose veg is listed by the kilo but bought one (or 100g) at a time. */
function looseItem(product: ShopProduct, rule: Rule): Pack | null {
  if (!/\bloose\b/i.test(product.name) || product.grams !== 1000) return null;
  const grams = rule.gramsEach ?? 100;
  const price = (pence: number) => Math.max(1, Math.round((pence * grams) / 1000));
  return {
    name: product.name,
    size: rule.unit === "each" ? 1 : grams,
    pence: price(product.pence),
    ...(product.cardPence ? { cardPence: price(product.cardPence) } : {}),
  };
}

/** Packs worth considering: nothing that costs more for less. */
function usefulPacks(packs: Pack[]): Pack[] {
  const sorted = [...packs].sort((a, b) => a.pence - b.pence || b.size - a.size);
  const out: Pack[] = [];
  for (const pack of sorted) {
    if (!out.length || pack.size > out[out.length - 1].size) out.push(pack);
  }
  return out;
}

/** The middle shop's cheapest pack (the dearer of two), to stand in for a missing price. */
function otherShops(byShop: Map<PriceShop, Pack[]>): Pack | null {
  const best = [...byShop.values()]
    .map((packs) => packs[0])
    .filter(Boolean)
    .sort((a, b) => a.pence - b.pence);
  return best.length ? best[Math.floor(best.length / 2)] : null;
}

/** Words on dearer ranges that don't change what the product is. */
const DEARER =
  /\b(?:yeo valley|rachel s|woodland|beech|(?:dry )?cured|golden yolk|blacktail|fr|half fat|strength|min)\b/g;

const plainer = (core: string) =>
  core
    .replace(DEARER, " ")
    .replace(/natural greek style/, "greek style natural")
    .replace(/\s+/g, " ")
    .trim();

type Cored = { product: ShopProduct; core: string };

/** The packs each shop sells that are this ingredient. */
function packsFor(rule: Rule, products: readonly Cored[]): Map<PriceShop, Pack[]> {
  const byShop = new Map<PriceShop, Pack[]>();
  if (!rule.want) return byShop;
  const want = new RegExp(`^(?:${rule.want.source})$`);
  for (const { product, core } of products) {
    if (!want.test(core)) continue;
    let pack = looseItem(product, rule);
    if (!pack) {
      const size = packSize(product, rule);
      if (!size) continue;
      pack = { name: product.name, size, pence: product.pence };
      if (product.cardPence) pack.cardPence = product.cardPence;
    }
    byShop.set(product.shop, [...(byShop.get(product.shop) ?? []), pack]);
  }
  for (const [shop, packs] of byShop) byShop.set(shop, usefulPacks(packs));
  return byShop;
}

/** Every known ingredient with this shop's packs, or an estimate. */
export function priceList(shop: PriceShop, products: readonly ShopProduct[]): PricedIngredient[] {
  const cores = products.map((product) => ({ product, core: productCore(product.name) }));
  const better = (quality: Quality) =>
    cores
      .filter(({ product }) => meets(product.name, quality))
      // "Organic Peppers" with no count or weight: no telling how many, so no fair price.
      .filter(({ product, core }) => product.count || product.grams || /\bbunch/i.test(product.name) || !/s$/.test(core))
      .map(({ product, core }) => ({ product, core: plainer(core) }));
  const pools: Record<Quality, Cored[]> = { organic: better("organic"), free_range: better("free_range") };

  const ordinary = cores.filter(({ product }) => !meets(product.name, "organic"));
  /** A shop whose only listing is organic surely sells a cheaper one too. */
  const ordinaryStand = (rule: Rule, packs: readonly Pack[]) => {
    if (!packs.length || !packs.every(({ name }) => meets(name, "organic"))) return null;
    const stand = otherShops(packsFor(rule, ordinary));
    return stand && stand.pence / stand.size < packs[0].pence / packs[0].size ? stand : null;
  };

  const version = (rule: Rule, quality: Quality) => {
    const byShop = packsFor(rule, pools[quality]);
    const own = byShop.get(shop);
    if (own?.length) return { packs: own };
    const stand = otherShops(byShop);
    return stand
      ? {
          packs: [{ name: withQuality(rule.key, quality), size: stand.size, pence: stand.pence }],
          estimate: "other shops" as const,
        }
      : null;
  };

  return RULES.map((rule) => {
    const byShop = packsFor(rule, cores);
    let packs = byShop.get(shop) ?? [];
    let estimate: PricedIngredient["estimate"];
    const plain = ordinaryStand(rule, packs);
    if ((!packs.length || plain) && !rule.staple) {
      const stand = plain ?? otherShops(byShop);
      if (stand) {
        packs = [{ name: rule.key, size: stand.size, pence: stand.pence }];
        estimate = "other shops";
      } else if (rule.guess) {
        packs = [rule.guess];
        estimate = "typical price";
      }
    }
    return {
      key: rule.key,
      unit: rule.unit,
      keeps: rule.keeps ?? false,
      packs,
      ...(rule.gramsEach ? { gramsEach: rule.gramsEach } : {}),
      ...(rule.sold ? { sold: rule.sold, perItem: rule.perItem ?? 1 } : {}),
      ...(rule.convert ? { convert: rule.convert } : {}),
      ...(estimate ? { estimate } : {}),
      ...(rule.group
        ? {
            group: rule.group,
            better: {
              organic: version(rule, "organic"),
              ...(FREE_RANGE.has(rule.key) ? { free_range: version(rule, "free_range") } : {}),
            },
          }
        : {}),
    };
  });
}
