import { parseIngredient as parseIngredientPI, type ParseIngredientOptions } from "parse-ingredient";
import { parse as parseJclind } from "@jclind/ingredient-parser";
import { parseIngredient as parseIngredientTS } from "ingredient-parser-ts";
import { canonicalOrRaw } from "./units.js";
import { emptyParsed, type ParseFn, type Parsed, type Quantity } from "./types.js";
import { parseHandRolled } from "./handrolled.js";

const clean = (s: string | null | undefined): string | null => {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t === "" ? null : t;
};

function range(min: number | null | undefined, max: number | null | undefined): Quantity {
  if (min == null || Number.isNaN(min)) return null;
  return max != null && max !== min ? [min, max] : min;
}

/** Parses strings such as "2", "1/2", "3/2" and "1 1/2". Returns null when it cannot. */
function numberFromString(s: string | null | undefined): number | null {
  if (!s) return null;
  let total = 0;
  for (const part of s.trim().split(/\s+/)) {
    const m = /^(\d+)\/(\d+)$/.exec(part);
    const v = m ? Number(m[1]) / Number(m[2]) : Number(part);
    if (Number.isNaN(v)) return null;
    total += v;
  }
  return total;
}

/**
 * parse-ingredient, used as shipped. The item is its `description` field with no splitting.
 * Section headers come from its own `isGroupHeader` flag.
 */
export const parseIngredientRaw = (raw: string, options?: ParseIngredientOptions): Parsed => {
  const r = parseIngredientPI(raw, options)[0];
  if (!r) return emptyParsed();
  if (r.isGroupHeader) return { ...emptyParsed(), header: true };
  return {
    quantity: range(r.quantity, r.quantity2),
    unit: canonicalOrRaw(r.unitOfMeasureID ?? r.unitOfMeasure),
    item: clean(r.description),
    note: null,
    header: false,
  };
};

/** Documented options: stop reading size words as units, and add units the library lacks. */
const TUNED_OPTIONS: ParseIngredientOptions = {
  ignoreUOMs: ["small", "medium", "large"],
  additionalUOMs: Object.fromEntries(
    ["jar", "packet", "bottle", "stalk", "slice", "handful", "splash", "tin"].map((u) => [u, { short: u, plural: `${u}s` }]),
  ),
};

/**
 * parse-ingredient with the options above plus the glue any caller would write:
 * drop parentheses and move everything after the first comma into the note.
 */
export const parseIngredientAdapted = (raw: string): Parsed => {
  const base = parseIngredientRaw(raw, TUNED_OPTIONS);
  if (base.header || !base.item) return base;
  const noParens = base.item.replace(/\([^)]*\)/g, " ");
  const comma = noParens.indexOf(",");
  return {
    ...base,
    item: clean(comma === -1 ? noParens : noParens.slice(0, comma)),
    note: comma === -1 ? null : clean(noParens.slice(comma + 1)),
  };
};

export const parseWithJclind: ParseFn = (raw) => {
  const r = parseJclind(raw);
  const q = r.quantity;
  return {
    quantity: range(q?.min ?? q?.value, q?.max ?? q?.value),
    unit: canonicalOrRaw(r.unit?.name),
    item: clean(r.ingredient?.name),
    note: clean([...(r.ingredient?.descriptors ?? []), ...(r.ingredient?.preparation ?? [])].join(", ")),
    header: false,
  };
};

/**
 * ingredient-parser-ts returns separate name spans. To keep alternatives such as
 * "salt and pepper" in one item, the adapter slices the original text from the first
 * name to the last name.
 */
export const parseWithTS: ParseFn = async (raw) => {
  const r = await parseIngredientTS(raw);
  const names = r.name.map((n) => n.text);
  let item: string | null = null;
  if (names.length === 1) item = names[0] ?? null;
  else if (names.length > 1) {
    const lower = raw.toLowerCase();
    const start = lower.indexOf((names[0] as string).toLowerCase());
    const last = (names[names.length - 1] as string).toLowerCase();
    const lastAt = lower.lastIndexOf(last);
    // The library sometimes copies an adjective into every name ("dried thyme"). Then the
    // names are not in the text, so fall back to joining them.
    item = start >= 0 && lastAt > start ? raw.slice(start, lastAt + last.length) : names.join(" or ");
  }
  // Composite amounts (such as "1 cup plus 2 tbsp") have no single quantity. Skip them.
  const first = r.amount.find((a): a is Extract<typeof a, { quantity: unknown }> => "quantity" in a);
  const unitName = typeof first?.unit === "object" && first.unit ? first.unit.name : (first?.unit as string | undefined);
  const notes = [r.size?.text, r.preparation?.text, r.comment?.text, r.purpose?.text];
  return {
    quantity: first ? range(numberFromString(String(first.quantity)), numberFromString(String(first.quantityMax))) : null,
    unit: canonicalOrRaw(unitName),
    item: clean(item),
    note: clean(notes.filter(Boolean).join(", ")),
    header: false,
  };
};

export interface Candidate {
  id: string;
  label: string;
  parse: ParseFn;
}

export const CANDIDATES: Candidate[] = [
  { id: "hand", label: "hand-rolled (this spike)", parse: parseHandRolled },
  { id: "pi", label: "parse-ingredient 3.2.0 (adapted)", parse: parseIngredientAdapted },
  { id: "pi-raw", label: "parse-ingredient 3.2.0 (as shipped)", parse: parseIngredientRaw },
  { id: "jclind", label: "@jclind/ingredient-parser 2.3.0", parse: parseWithJclind },
  { id: "ts", label: "ingredient-parser-ts 1.0.0", parse: parseWithTS },
];

export type { Parsed };
