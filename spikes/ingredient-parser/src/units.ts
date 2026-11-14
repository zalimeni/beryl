/** Canonical unit name -> accepted spellings (lowercase, no trailing dot). */
const UNIT_ALIASES: Record<string, string[]> = {
  tsp: ["tsp", "tsps", "tspn", "teaspoon", "teaspoons"],
  tbsp: ["tbsp", "tbsps", "tbs", "tbl", "tbls", "tablespoon", "tablespoons"],
  cup: ["cup", "cups", "c"],
  "fl oz": ["fl oz", "fluid ounce", "fluid ounces", "fluid_ounce", "fluid_ounces"],
  pint: ["pint", "pints", "pt", "pts"],
  quart: ["quart", "quarts", "qt", "qts"],
  gallon: ["gallon", "gallons", "gal", "gals"],
  oz: ["oz", "ounce", "ounces"],
  lb: ["lb", "lbs", "pound", "pounds"],
  g: ["g", "gram", "grams"],
  kg: ["kg", "kgs", "kilogram", "kilograms"],
  mg: ["mg", "milligram", "milligrams"],
  ml: ["ml", "milliliter", "milliliters", "millilitre", "millilitres"],
  l: ["l", "liter", "liters", "litre", "litres"],
  can: ["can", "cans", "tin", "tins"],
  jar: ["jar", "jars"],
  package: ["package", "packages", "pkg", "pkgs", "pack", "packs"],
  packet: ["packet", "packets"],
  bag: ["bag", "bags"],
  bottle: ["bottle", "bottles"],
  box: ["box", "boxes"],
  bunch: ["bunch", "bunches"],
  clove: ["clove", "cloves"],
  head: ["head", "heads"],
  sprig: ["sprig", "sprigs"],
  stalk: ["stalk", "stalks"],
  slice: ["slice", "slices"],
  piece: ["piece", "pieces"],
  pinch: ["pinch", "pinches"],
  dash: ["dash", "dashes"],
  handful: ["handful", "handfuls"],
  splash: ["splash", "splashes"],
  stick: ["stick", "sticks"],
  dozen: ["dozen"],
};

const LOOKUP = new Map<string, string>();
for (const [canonical, aliases] of Object.entries(UNIT_ALIASES)) {
  for (const alias of aliases) LOOKUP.set(alias, canonical);
}

/** Units that describe a package. A size such as "(14 oz)" usually sits before one. */
export const CONTAINER_UNITS = new Set(["can", "jar", "package", "packet", "bag", "bottle", "box"]);

/** Units that imply "1" when no number is written ("pinch of salt"). */
export const SMALL_AMOUNT_UNITS = new Set(["pinch", "dash", "handful", "splash"]);

/** Maps any spelling to its canonical unit, or null when the token is not a known unit. */
export function normalizeUnit(token: string | null | undefined): string | null {
  if (!token) return null;
  const key = token.toLowerCase().replace(/\.+$/, "").trim();
  return LOOKUP.get(key) ?? null;
}

/**
 * Comparison key for units. Known units use their canonical name. Unknown units
 * (such as "ribs" or "knob") compare by their lowercase singular text, so two different
 * unknown units never count as equal.
 */
export function unitKey(token: string | null | undefined): string | null {
  if (!token) return null;
  const known = normalizeUnit(token);
  if (known) return known;
  const text = token.toLowerCase().replace(/\.+$/, "").trim();
  return text.endsWith("s") && !text.endsWith("ss") ? text.slice(0, -1) : text;
}

/** Like normalizeUnit, but keeps unknown tokens (lowercased) so mismatches stay visible. */
export function canonicalOrRaw(token: string | null | undefined): string | null {
  if (!token) return null;
  return normalizeUnit(token) ?? token.toLowerCase().replace(/\.+$/, "").trim();
}
