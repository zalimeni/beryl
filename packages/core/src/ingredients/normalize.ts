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
 * Put one ingredient line into a plain, predictable form.
 *
 * - Collapses white space and strips a leading bullet.
 * - Turns unicode fractions into "1/2" style, so "1½" becomes "1 1/2".
 * - Reads "1-1/2" and "1 and 1/2" as the mixed number "1 1/2".
 * - Removes thousands commas in "1,000".
 * - Drops an alternative measure after a slash: "25 g/1 oz" becomes "25 g".
 * - Puts a space between a number and a unit ("250g") and around range dashes ("2-3").
 * - Drops trailing dots, colons, semicolons, and stars.
 *
 * Parentheses are kept. The parser reads them next.
 */
export function cleanLine(raw: string): string {
  let text = collapseSpace(raw);
  text = text.replace(/[–—−]/g, '-').replace(/&/g, ' and ');
  text = text.replace(/^[-•*·]\s+/, '');
  // "1⁄2" uses the fraction slash (U+2044). Write it as a plain slash.
  text = text.replace(/(\d)\s*⁄\s*(\d)/g, '$1/$2');
  const fractions = new RegExp(`(\\d)?\\s*([${UNICODE_FRACTION_CHARS}])`, 'g');
  text = text.replace(
    fractions,
    (_match, whole: string | undefined, fraction: string) =>
      `${whole ? `${whole} ` : ''}${UNICODE_FRACTIONS[fraction]}`,
  );
  text = text.replace(/(\d+)-(\d+\/\d+)/g, '$1 $2');
  text = text.replace(/(\d+) and (\d+\/\d+)/g, '$1 $2');
  text = text.replace(/(\d),(\d{3})\b/g, '$1$2');
  text = text.replace(/([a-z])\s*\/\s*\d[\d.]*\s*[a-z]+\b/gi, '$1');
  text = text.replace(/(\d)([a-z])/gi, '$1 $2');
  text = text.replace(/(\d)\s*-\s*(?=[\d.])/g, '$1 - ');
  text = text.replace(/[.;:*]+$/, '');
  return collapseSpace(text);
}
