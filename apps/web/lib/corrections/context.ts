// What the app records about the first reading of a line. Pure.
//
// The server builds this from the line's stored original text and the
// current parser. It never uses a reading sent by the browser, so a crafted
// request cannot plant a false test case.

import {
  buildParserReading,
  parseIngredientLine,
  PARSER_VERSION,
  reviewReasonsWithMatch,
  type ParserReading,
} from '@beryl/core';

/** The parts of a stored line that the first reading depends on. */
export interface LineForCorrection {
  original_text: string;
  needs_review: boolean;
  canonical_ingredient_id: string | null;
  /** The item stored when the line was saved. Null for lines saved before it was kept. */
  item?: string | null;
}

/**
 * The wording a match works on: the item stored with the line, which is what
 * "New ingredients" groups by, or else a fresh parse for a line saved before
 * the item was stored. A fresh parse can differ from the stored item after a
 * parser change, and then a match would miss the rest of the group.
 */
export function lineWording(line: LineForCorrection): string | null {
  return line.item ?? parseIngredientLine(line.original_text).item;
}

/** The arguments of `record_line_correction` that the app supplies. */
export interface CorrectionContext {
  parsed: ParserReading;
  parser_version: string;
  /** The flag reason codes the line had at the time. Empty for an unflagged line. */
  flag_reasons: string[];
}

/**
 * Re-parse the stored original text with the current parser. The flag
 * reasons are the ones that put the line in the list: the parser's reasons,
 * plus `unmatched-item` when the line has no ingredient. A line that is not
 * flagged has none. With `storedWording`, the item in the first reading is the
 * stored one (see `lineWording`), so the record agrees with a match.
 */
export function buildCorrectionContext(
  line: LineForCorrection,
  options: { storedWording?: boolean } = {},
): CorrectionContext {
  const parsed = parseIngredientLine(line.original_text);

  const reasons = line.needs_review
    ? reviewReasonsWithMatch(parsed, {
        id: line.canonical_ingredient_id,
        method: line.canonical_ingredient_id === null ? 'none' : 'name',
      })
    : [];
  const reading = buildParserReading(parsed);
  // For a match, the record names the same wording the match used.
  if (options.storedWording) reading.item = lineWording(line);
  return {
    parsed: reading,
    parser_version: PARSER_VERSION,
    flag_reasons: reasons,
  };
}
