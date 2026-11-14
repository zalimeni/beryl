import { normalizeUnit } from "./units.js";
import type { Parsed } from "./types.js";

/**
 * The "needs review" rule. It looks only at the raw line and the parsed result,
 * so it works on top of any parser. A line is flagged when at least one reason fires.
 */
export type FlagReason =
  | "no-item"
  | "digit-in-item"
  | "quantity-missing"
  | "unknown-unit"
  | "alternative"
  | "multi-item"
  | "compound-amount"
  | "bad-quantity"
  /** Added by the optional second-opinion check, not by flagReasons(). */
  | "disagreement";

const FRAC = "[½¼¾⅓⅔⅛⅜⅝⅞]";
const NUM = String.raw`(?:\d+\s+\d+\/\d+|\d+\s*${FRAC}|\d+\/\d+|\d*\.?\d+|${FRAC})`;
const LEADING_QUANTITY = new RegExp(
  String.raw`^(?:(?:about|approximately|roughly|scant|heaping|heaped|generous)\s+)?${NUM}(?:\s*(?:-|–|to|or)\s*${NUM})?`,
  "i",
);
const STARTS_WITH_NUMBER = new RegExp(String.raw`^(?:\d|\.\d|${FRAC}|(?:one|two|three|four|five|six|seven|eight|nine|ten|an?|half)\s)`, "i");
/** Words that look like a measure but are not in the unit table. */
const UNIT_LIKE = new Set(["inch", "inches", "cm", "mm", "knob", "scoop", "drizzle", "wedge", "wedges", "cube", "cubes", "sheet", "sheets", "strip", "strips"]);

const stripBullet = (raw: string) => raw.trim().replace(/^[-•*·]\s+/, "");

/** The token right after the leading quantity (and any parenthesis), or null. */
function tokenAfterQuantity(raw: string): string | null {
  const text = stripBullet(raw).replace(/^\.(?=\d)/, "0.");
  const m = LEADING_QUANTITY.exec(text);
  if (!m) return null;
  const rest = text.slice(m[0].length).replace(/^\s*\([^)]*\)/, "").trim();
  return rest.split(/\s+/)[0] || null;
}

function looksLikeUnknownUnit(token: string): boolean {
  if (normalizeUnit(token)) return false;
  if (token.toLowerCase() === "x") return false;
  return /^[a-z]{1,2}\.?$/i.test(token) || /^[a-z]+\.$/i.test(token) || UNIT_LIKE.has(token.toLowerCase());
}

/** A range that runs backwards ("1-1/2" read as [1, 0.5]) or a non-positive amount. */
function hasImpossibleQuantity({ quantity }: Parsed): boolean {
  if (quantity === null) return false;
  return Array.isArray(quantity) ? quantity[0] > quantity[1] || quantity[0] <= 0 : quantity <= 0;
}

export function flagReasons(raw: string, parsed: Parsed): FlagReason[] {
  if (parsed.header) return [];
  const reasons: FlagReason[] = [];
  const line = stripBullet(raw);

  if (!parsed.item) reasons.push("no-item");
  if (parsed.item && /\d/.test(parsed.item)) reasons.push("digit-in-item");
  if (hasImpossibleQuantity(parsed)) reasons.push("bad-quantity");
  if (parsed.quantity === null && STARTS_WITH_NUMBER.test(line)) reasons.push("quantity-missing");
  if (parsed.unit === null && parsed.quantity !== null) {
    const token = tokenAfterQuantity(raw);
    if (token && looksLikeUnknownUnit(token)) reasons.push("unknown-unit");
  }
  const withoutNumberAlternatives = line.replace(new RegExp(`${NUM}\\s+(?:or|to)\\s+${NUM}`, "gi"), " ");
  if (/\b(?:or|and\/or)\b/i.test(withoutNumberAlternatives) || /[a-z]\/[a-z]/i.test(line)) reasons.push("alternative");
  if (parsed.item && /\b(?:and|&)\b/i.test(parsed.item)) reasons.push("multi-item");
  if (new RegExp(String.raw`\bplus\s+${NUM}|\+\s*${NUM}`, "i").test(line)) reasons.push("compound-amount");
  return reasons;
}

export const needsReview = (raw: string, parsed: Parsed): boolean => flagReasons(raw, parsed).length > 0;
