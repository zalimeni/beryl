// Find the lines a recipe save rewrote. Pure.
//
// A save replaces every line, so the editor cannot say which line became
// which. This lines up the old and new texts and treats an old line as
// rewritten when it was replaced in place: dropped where a new line was
// added. A line that was only removed, or only moved, is not an edit.

import { buildCorrectionContext, type LineForCorrection } from './context';

/** A stored line before the save. */
export interface OldLine extends LineForCorrection {
  id: string;
}

/** One entry of the `edits` argument of `save_recipe_recording_edits`. */
export interface LineEdit {
  line_id: string;
  original_text: string;
  parsed: ReturnType<typeof buildCorrectionContext>['parsed'];
  parser_version: string;
  flag_reasons: string[];
}

/** Only this many lines of each side are compared, to bound the work. */
export const MAX_COMPARED_LINES = 500;

/** Spacing does not count as an edit. */
function normalize(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * The old lines that were rewritten. Lines are aligned by their longest
 * common run of unchanged texts. Between two unchanged lines, the old lines
 * that are gone pair up, in order, with the new lines that were added. Each
 * pair is one rewritten line. Extra old lines were removed. Extra new lines
 * were added.
 */
export function findEditedLines<T extends { original_text: string }>(
  oldLines: readonly T[],
  newTexts: readonly string[],
): T[] {
  const before = oldLines.slice(0, MAX_COMPARED_LINES).map((line) => normalize(line.original_text));
  const after = newTexts.slice(0, MAX_COMPARED_LINES).map(normalize);
  const n = before.length;
  const m = after.length;

  // lcs[i][j]: length of the longest common run of before[i..] and after[j..].
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i]![j] =
        before[i] === after[j]
          ? lcs[i + 1]![j + 1]! + 1
          : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }

  const edited: T[] = [];
  let gone: T[] = [];
  let added = 0;
  const closeGap = () => {
    edited.push(...gone.slice(0, added));
    gone = [];
    added = 0;
  };

  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && before[i] === after[j]) {
      closeGap();
      i++;
      j++;
    } else if (j >= m || (i < n && lcs[i + 1]![j]! >= lcs[i]![j + 1]!)) {
      gone.push(oldLines[i]!);
      i++;
    } else {
      added++;
      j++;
    }
  }
  closeGap();
  return edited;
}

/**
 * The `edits` for a save: each rewritten old line with its first reading,
 * built from its stored text with the current parser.
 */
export function buildLineEdits(
  oldLines: readonly OldLine[],
  newTexts: readonly string[],
): LineEdit[] {
  return findEditedLines(oldLines, newTexts).map((line) => {
    const context = buildCorrectionContext(line);
    return {
      line_id: line.id,
      original_text: line.original_text,
      parsed: context.parsed,
      parser_version: context.parser_version,
      flag_reasons: context.flag_reasons,
    };
  });
}
