// The ingredient lines of the editor's text, and the Fix line sheet's fields for
// one of them. Pure.

import { formatAmountRange, parseIngredientLine } from '@beryl/core';
import { UNIT_KEYS } from '../corrections/fix-reading';
import type { SheetValues } from '../corrections/line-sheet';

export interface EditorLine {
  /** The line's place among the textarea's lines. */
  index: number;
  text: string;
  needsCheck: boolean;
}

/** The ingredient lines of the text. Blank lines and section headers are left out. */
export function editorLines(text: string): EditorLine[] {
  const lines: EditorLine[] = [];
  text.split('\n').forEach((raw, index) => {
    if (raw.trim() === '') return;
    const parsed = parseIngredientLine(raw);
    if (parsed.isSectionHeader) return;
    lines.push({ index, text: raw.trim(), needsCheck: parsed.needsReview });
  });
  return lines;
}

/** The sheet's fields for a line of text, as the parser reads it. */
export function sheetValuesFromText(text: string): SheetValues {
  const parsed = parseIngredientLine(text);
  return {
    amount: formatAmountRange(parsed.quantity, parsed.quantityMax),
    unit: parsed.unit !== null && UNIT_KEYS.includes(parsed.unit) ? parsed.unit : '',
    ingredient: parsed.item ?? '',
    note: parsed.note ?? '',
    buyAs: '',
  };
}
