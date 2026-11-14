import { CONTAINER_UNITS, SMALL_AMOUNT_UNITS, normalizeUnit } from "./units.js";
import { emptyParsed, type Parsed, type Quantity } from "./types.js";

const UNICODE_FRACTIONS: Record<string, string> = {
  "½": "1/2", "¼": "1/4", "¾": "3/4", "⅓": "1/3", "⅔": "2/3",
  "⅛": "1/8", "⅜": "3/8", "⅝": "5/8", "⅞": "7/8",
};
const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, half: 0.5,
};
const APPROX = new Set(["about", "approximately", "approx", "roughly", "scant", "heaping", "heaped", "generous", "around", "~"]);
const SIZES = new Set(["small", "medium", "large", "jumbo", "extra-large"]);
const ADVERBS = new Set(["finely", "freshly", "coarsely", "thinly", "thickly", "roughly", "lightly"]);
const PREP = new Set([
  "chopped", "minced", "diced", "sliced", "grated", "shredded", "melted", "softened",
  "drained", "rinsed", "peeled", "cubed", "crumbled", "beaten", "divided", "thawed",
  "toasted", "trimmed", "halved", "quartered", "mashed", "packed", "sifted", "chilled",
  "cooked", "juiced",
]);

const isInt = (t: string) => /^\d+$/.test(t);
const isFraction = (t: string) => /^\d+\/\d+$/.test(t);
const isDecimal = (t: string) => /^\d*\.\d+$/.test(t);
const isNumeric = (t: string) => isInt(t) || isFraction(t) || isDecimal(t);

function toNumber(t: string): number {
  if (isFraction(t)) {
    const [n, d] = t.split("/").map(Number) as [number, number];
    return n / d;
  }
  return Number(t);
}

/** Clean up the raw line. Returns the text plus notes pulled out of parentheses. */
function normalize(raw: string): { text: string; notes: string[] } {
  const notes: string[] = [];
  let s = raw.replace(/\s+/g, " ").trim();
  s = s.replace(/(\d)?([½¼¾⅓⅔⅛⅜⅝⅞])/g, (_m, d: string | undefined, f: string) => `${d ? d + " " : ""}${UNICODE_FRACTIONS[f]}`);
  s = s.replace(/[–—]/g, "-").replace(/&/g, " and ").replace(/^[-•*·]\s+/, "");
  // Parentheses: a digit inside means a measure such as "(14 oz)". Drop it. Otherwise keep it as a note.
  s = s.replace(/\(([^)]*)\)/g, (_m, inner: string) => {
    if (!/\d/.test(inner)) notes.push(inner.trim());
    return " ";
  });
  s = s.replace(/([a-z])\s*\/\s*\d[\d.]*\s*[a-z]+\b/gi, "$1"); // "25 g/1 oz" -> "25 g"
  s = s.replace(/(\d)([a-z])/gi, "$1 $2"); // "250g" -> "250 g"
  s = s.replace(/(\d)\s*-\s*(?=[\d.])/g, "$1 - "); // "2-3" -> "2 - 3"
  s = s.replace(/[.;:*]+$/, "").replace(/\s+/g, " ").trim();
  return { text: s, notes };
}

function isHeader(raw: string): boolean {
  const s = raw.replace(/\s+/g, " ").trim();
  if (/\d/.test(s) || s.includes(",")) return false;
  return /^for (the )?[a-z ]+:?$/i.test(s) || (/:$/.test(s) && s.split(" ").length <= 4);
}

/** Reads a number at tokens[i]. Handles "2", "1/2", "1.5", "1 1/2" and number words. */
function readNumber(tokens: string[], i: number): { value: number; next: number } | null {
  const t = tokens[i]?.toLowerCase();
  if (t === undefined) return null;
  if (t in NUMBER_WORDS && !isNumeric(t)) {
    const skipArticle = t === "half" && ["a", "an"].includes(tokens[i + 1]?.toLowerCase() ?? "");
    return { value: NUMBER_WORDS[t] as number, next: i + (skipArticle ? 2 : 1) };
  }
  if (!isNumeric(t)) return null;
  const nextTok = tokens[i + 1];
  if (isInt(t) && nextTok !== undefined && isFraction(nextTok)) {
    return { value: Number(t) + toNumber(nextTok), next: i + 2 };
  }
  return { value: toNumber(t), next: i + 1 };
}

/** Reads a number or a range such as "2 - 3", "2 to 3", "1 or 2". */
function readQuantity(tokens: string[], i: number): { quantity: Quantity; next: number } | null {
  const first = readNumber(tokens, i);
  if (!first) return null;
  const joiner = tokens[first.next]?.toLowerCase();
  if (joiner === "-" || joiner === "to" || joiner === "or") {
    const second = readNumber(tokens, first.next + 1);
    if (second && isNumeric(tokens[first.next + 1] ?? "")) {
      return { quantity: [first.value, second.value], next: second.next };
    }
  }
  return { quantity: first.value, next: first.next };
}

/** Reads a unit at tokens[i], including two-word "fl oz". */
function readUnit(tokens: string[], i: number): { unit: string; next: number } | null {
  const t = tokens[i]?.toLowerCase().replace(/\.+$/, "");
  if (t === undefined) return null;
  if ((t === "fl" || t === "fluid") && normalizeUnit(tokens[i + 1]) === "oz") return { unit: "fl oz", next: i + 2 };
  const unit = normalizeUnit(t);
  return unit ? { unit, next: i + 1 } : null;
}

/** Skips a package size such as "14 oz", "15-ounce" or "x 400 g" that sits before a container word. */
function skipPackageSize(tokens: string[], i: number): number {
  let j = i;
  if (tokens[j]?.toLowerCase() === "x") j += 1;
  const t = tokens[j] ?? "";
  if (/^\d[\d.]*-[a-z.]+$/i.test(t)) return j + 1;
  const unit = readUnit(tokens, j + 1);
  if ((isInt(t) || isDecimal(t)) && unit && CONTAINER_UNITS.has(normalizeUnit(tokens[unit.next]) ?? "")) return unit.next;
  return i;
}

export function parseHandRolled(raw: string): Parsed {
  const result = emptyParsed();
  if (isHeader(raw)) return { ...result, header: true };

  const { text, notes } = normalize(raw);
  const commaAt = text.indexOf(",");
  const head = commaAt === -1 ? text : text.slice(0, commaAt);
  const tail = commaAt === -1 ? "" : text.slice(commaAt + 1).trim();
  const tokens = head.split(" ").filter(Boolean);
  let i = 0;

  while (APPROX.has(tokens[i]?.toLowerCase() ?? "")) notes.push(tokens[i++] as string);

  const qty = readQuantity(tokens, i);
  if (qty) {
    result.quantity = qty.quantity;
    i = qty.next;
  }
  if (qty || SMALL_AMOUNT_UNITS.has(readUnit(tokens, i)?.unit ?? "")) {
    // Between the number and the unit: modifiers, package sizes, "x".
    for (let moved = true; moved; ) {
      moved = false;
      const word = tokens[i]?.toLowerCase() ?? "";
      if (APPROX.has(word) || SIZES.has(word)) { notes.push(word); i += 1; moved = true; continue; }
      const afterSize = skipPackageSize(tokens, i);
      if (afterSize !== i) { i = afterSize; moved = true; }
    }
    const unit = readUnit(tokens, i);
    if (unit) {
      result.unit = unit.unit;
      i = unit.next;
      if (result.quantity === null) result.quantity = 1;
      if (tokens[i]?.toLowerCase() === "each") notes.push(tokens[i++] as string);
      i = compoundAmount(tokens, i, notes);
    }
  }
  if (tokens[i]?.toLowerCase() === "of") i += 1;

  // Leading size and preparation words belong to the note, not the item.
  for (;;) {
    const word = tokens[i]?.toLowerCase() ?? "";
    const next = tokens[i + 1]?.toLowerCase() ?? "";
    if (SIZES.has(word) || PREP.has(word)) { notes.push(word); i += 1; }
    else if (ADVERBS.has(word) && PREP.has(next)) { notes.push(`${word} ${next}`); i += 2; }
    else break;
  }

  let item = tokens.slice(i).join(" ");
  const trailing = /\s+(to taste|for [a-z ]+|optional)$/i.exec(item);
  if (trailing) {
    notes.push(trailing[1] as string);
    item = item.slice(0, trailing.index);
  }
  if (tail) notes.push(tail);
  result.item = item.trim().toLowerCase() || null;
  result.note = notes.length ? notes.join(", ") : null;
  return result;
}

/** Handles "plus 2 tbsp", "+ 2 tbsp" and "1 lb 2 oz". The second amount goes to the note. */
function compoundAmount(tokens: string[], i: number, notes: string[]): number {
  const start = i;
  if (["plus", "+"].includes(tokens[i]?.toLowerCase() ?? "")) i += 1;
  const second = readQuantity(tokens, i);
  const unit = second ? readUnit(tokens, second.next) : null;
  if (!second || !unit) return start;
  notes.push(tokens.slice(start, unit.next).join(" "));
  return unit.next;
}
