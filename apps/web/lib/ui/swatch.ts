// The decorative tile on a recipe card. Pure.

/** The swatch colours the tokens define. */
export const SWATCH_COUNT = 4;

/**
 * The first letter or digit of a title, in capitals. A title with neither,
 * such as one made only of symbols, gets "#".
 */
export function firstLetter(title: string): string {
  const match = /[\p{L}\p{N}]/u.exec(title);
  return match ? match[0].toLocaleUpperCase('en') : '#';
}

/**
 * Pick one of the swatch colours, from 1 to 4, from the title. The same
 * title always gets the same colour, so a card does not change between
 * visits. Case does not matter.
 */
export function swatchNumber(title: string): number {
  let sum = 0;
  for (const char of title.toLocaleLowerCase('en')) {
    sum += char.codePointAt(0) ?? 0;
  }
  return (sum % SWATCH_COUNT) + 1;
}
