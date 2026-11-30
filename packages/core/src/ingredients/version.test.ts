import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { parseIngredientLine } from './parse';
import { buildParserReading } from './reading';
import { PARSER_VERSION } from './version';

/**
 * A small, frozen set of lines that covers the main shapes. Do not edit it
 * to make a test pass. Changing a line changes the hash.
 */
const SAMPLE = [
  '2 tbsp olive oil',
  '1 large onion, diced',
  '1/2 cup rice',
  '3-4 cloves garlic',
  '1 (14 oz) can diced tomatoes, undrained',
  '15 oz can black beans',
  '1 cup milk (or cream)',
  'butter or oil',
  'Butter 1/2 cup',
  'Butter (1/2 cup)',
  'a pinch of salt',
  'a few sprigs fresh thyme',
  '1 cup plus 2 tbsp flour',
  '2 x 400g tins chickpeas',
  'juice of 1 lemon',
  '1-inch piece ginger',
  'Spices: cumin, paprika, salt',
  'two or three cloves garlic',
  '1 and 1/2 cups water',
  '400 g spaghetti',
  'salt and pepper, to taste',
  '2 ears corn',
  '1 lb 2 oz potatoes',
  '1 cup unknownword stuff',
  'For the sauce:',
  '',
] as const;

/**
 * The version and the hash of the sample's readings, stored together. When
 * the parser output changes, raise PARSER_VERSION in version.ts, then copy
 * the new version and hash here. See the rule in version.ts.
 */
const STORED = {
  version: '11',
  hash: '979d78d6b4b1f848559065a4365aa16a909b9fe40db54deece5e82266ec8e02f',
} as const;

function sampleHash(): string {
  const readings = SAMPLE.map((line) => {
    const parsed = parseIngredientLine(line);
    return {
      line,
      isSectionHeader: parsed.isSectionHeader,
      section: parsed.section,
      reading: buildParserReading(parsed),
    };
  });
  return createHash('sha256').update(JSON.stringify(readings)).digest('hex');
}

describe('PARSER_VERSION', () => {
  it('is a non-empty string', () => {
    expect(typeof PARSER_VERSION).toBe('string');
    expect(PARSER_VERSION.trim()).not.toBe('');
  });

  it('changes whenever the parser output on the frozen sample changes', () => {
    const hash = sampleHash();
    if (PARSER_VERSION === STORED.version) {
      expect(
        hash,
        `The parser output on the frozen sample changed, but PARSER_VERSION is still "${PARSER_VERSION}". ` +
          `Raise PARSER_VERSION in version.ts. Then set STORED in this file to the new version and this hash: ${hash}`,
      ).toBe(STORED.hash);
    } else {
      expect.fail(
        `PARSER_VERSION is "${PARSER_VERSION}" but this file stores "${STORED.version}". ` +
          `Set STORED to { version: '${PARSER_VERSION}', hash: '${hash}' }.`,
      );
    }
  });
});
