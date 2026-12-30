// GENERATED from packages/core/src/ingredients/normalize.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

/** Text clean-up shared by the parser and the flag rule. */

const UNICODE_FRACTIONS: Readonly<Record<string, string>> = {
  '½': '1/2',
  '⅓': '1/3',
  '⅔': '2/3',
  '¼': '1/4',
  '¾': '3/4',
  '⅕': '1/5',
  '⅖': '2/5',
  '⅗': '3/5',
  '⅘': '4/5',
  '⅙': '1/6',
  '⅚': '5/6',
  '⅛': '1/8',
  '⅜': '3/8',
  '⅝': '5/8',
  '⅞': '7/8',
};

const UNICODE_FRACTION_CHARS = Object.keys(UNICODE_FRACTIONS).join('');

/** Collapse any run of white space (tabs and no-break spaces included) to one space. */
export const collapseSpace = (text: string): string => text.replace(/\s+/g, ' ').trim();

/**
 * Tidy parentheses. Nested groups become one flat group, so `((optional))`
 * is `(optional)`. A missing closing parenthesis is added, and a stray
 * closing one is dropped. Stray punctuation inside a group goes, so
 * `(, minced)` is `(minced)`. An empty group goes.
 */
function tidyParens(text: string): string {
  let depth = 0;
  let out = '';
  for (const char of text) {
    if (char === '(') {
      depth += 1;
      if (depth === 1) out += char;
    } else if (char === ')') {
      if (depth === 0) continue;
      depth -= 1;
      if (depth === 0) out += char;
    } else {
      out += char;
    }
  }
  if (depth > 0) out += ')';
  return out
    .replace(/\(\s*[,;:.-]+\s*/g, '(')
    .replace(/\s*[,;:]+\s*\)/g, ')')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/\(\)/g, ' ');
}

/** Drop alternative measures after a slash: "25 g/1 oz" and "250 ml/8 fl oz/1 cup" become the first measure. */
function dropSlashMeasures(text: string): string {
  const pattern = /([a-z])\.?\s*\/\s*\d[\d.]*(?:\s+\d+\/\d+)?\s*(?:fl\.?\s*oz|[a-z]+)\b\.?/gi;
  let previous = text;
  for (let pass = 0; pass < 4; pass += 1) {
    const next = previous.replace(pattern, '$1');
    if (next === previous) break;
    previous = next;
  }
  return previous;
}

/**
 * Put one ingredient line into a plain, predictable form.
 *
 * - Collapses white space and strips a leading bullet.
 * - Turns unicode fractions into "1/2" style, so "1½" becomes "1 1/2".
 * - Reads "1-1/2" and "1 and 1/2" as the mixed number "1 1/2".
 * - Removes thousands commas in "1,000".
 * - Drops an alternative measure after a slash: "25 g/1 oz" becomes "25 g".
 * - Flattens nested parentheses and removes stray punctuation inside them.
 * - Reads a semicolon as a comma, and drops commas that stand alone.
 * - Reads an inch mark after a number as a word: `1" piece` is "1 inch piece".
 * - Puts a space between a number and a unit ("250g") and around range dashes ("2-3").
 * - Drops trailing dots, colons, semicolons, and stars.
 *
 * Parentheses are kept. The parser reads them next.
 */
export function cleanLine(raw: string): string {
  let text = collapseSpace(raw);
  text = text.replace(/[–—−]/g, '-').replace(/&/g, ' and ');
  text = text.replace(/[[{]/g, '(').replace(/[\]}]/g, ')');
  text = text.replace(/^[-•*·]\s+/, '');
  // "1⁄2" uses the fraction slash (U+2044). Write it as a plain slash.
  text = text.replace(/(\d)\s*⁄\s*(\d)/g, '$1/$2');
  const fractions = new RegExp(`(\\d)?\\s*([${UNICODE_FRACTION_CHARS}])`, 'g');
  text = text.replace(
    fractions,
    (match: string, whole: string | undefined, fraction: string) =>
      `${whole ? `${whole} ` : /^\s/.test(match) ? ' ' : ''}${UNICODE_FRACTIONS[fraction]}`,
  );
  text = text.replace(/(?<![\d/])(\d+)-(\d+\/\d+)/g, '$1 $2');
  text = text.replace(/(\d+) and (\d+\/\d+)/g, '$1 $2');
  text = text.replace(/(\d),(\d{3})\b/g, '$1$2');
  text = text.replace(/(\d)\s*["″”](?=\s|$)/g, '$1 inch');
  text = text.replace(/(\d)([a-z])/gi, '$1 $2');
  text = dropSlashMeasures(text);
  text = text.replace(/(\d)\s*-\s*(?=[\d.])/g, '$1 - ');
  text = tidyParens(text.replace(/\s*;\s*/g, ', '));
  text = text
    .replace(/\s+,/g, ',')
    .replace(/,(?:\s*,)+/g, ',')
    .replace(/,(?=[a-z(])/gi, ', ');
  text = text.replace(/^[\s,]+|[\s,]+$/g, '');
  text = text.replace(/[.;:*]+$/, '');
  return collapseSpace(text);
}

/**
 * Replace each "(...)" with a space, from each "(" to the next ")". The same
 * result as replacing /\([^)]*\)/g, but in one pass: that pattern takes
 * quadratic time on a long run of "(" with no ")".
 */
export function dropParentheses(text: string): string {
  let out = '';
  let done = 0;
  for (;;) {
    const open = text.indexOf('(', done);
    const close = open === -1 ? -1 : text.indexOf(')', open + 1);
    if (close === -1) return out + text.slice(done);
    out += `${text.slice(done, open)} `;
    done = close + 1;
  }
}
