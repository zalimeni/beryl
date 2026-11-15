import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractRecipeFromHtml } from './extract';

/**
 * Anonymized structures of real recipe pages, in two batches. See the README
 * in each folder. Counts below were checked against a second, independent
 * count of the JSON in each page. Warnings are
 * what the extractor says today. Pages 01 and 07 have a block with a trailing
 * comma, which is not valid JSON. The extractor skips that block, as it
 * should, and still reads the recipe.
 *
 * The second batch (45 pages, issue #83) has no block that is invalid JSON. One
 * page writes the script type without quotes, and the extractor reads it.
 *
 * No page fails today. If a later extractor change breaks one, mark it as an
 * expected failure with a reason. Do not edit the page.
 */
const DIR = join(import.meta.dirname, '../../testdata/recipe-import/real-structures');
const DIR2 = join(import.meta.dirname, '../../testdata/recipe-import/real-structures-2');

type Row = [file: string, ingredients: number, steps: number, warnings: string[]];

const ROWS: Row[] = [
  [
    '01.html',
    8,
    0,
    ['No steps found.', 'No servings found.', 'A time on the page could not be read.'],
  ],
  ['02.html', 19, 8, []],
  ['03.html', 12, 7, []],
  ['04.html', 14, 9, []],
  ['05.html', 16, 5, []],
  ['06.html', 15, 6, []],
  [
    '07.html',
    11,
    0,
    ['No steps found.', 'No servings found.', 'A time on the page could not be read.'],
  ],
  ['08.html', 16, 4, []],
  ['09.html', 22, 4, ['A time on the page could not be read.']],
  ['10.html', 13, 3, []],
  ['11.html', 9, 6, []],
  ['12.html', 13, 0, ['No steps found.']],
  ['13.html', 12, 8, []],
  ['14.html', 11, 8, []],
  ['15.html', 11, 5, []],
  ['16.html', 13, 5, []],
  ['17.html', 6, 17, []],
  ['18.html', 14, 3, ['No times found on the page.']],
  ['19.html', 15, 5, []],
  ['20.html', 17, 4, []],
  ['21.html', 7, 8, []],
  ['22.html', 12, 5, ['Only a total time was found. It is used as active time.']],
  [
    '23.html',
    11,
    8,
    ['No servings found.', 'Only a total time was found. It is used as active time.'],
  ],
  ['24.html', 25, 15, []],
  ['25.html', 10, 5, []],
  ['26.html', 15, 4, []],
  ['27.html', 6, 6, []],
  ['28.html', 18, 14, []],
  ['29.html', 14, 3, []],
  ['30.html', 15, 5, ['A time on the page could not be read.']],
  ['31.html', 7, 10, []],
  ['32.html', 10, 7, []],
  ['33.html', 14, 6, []],
  ['34.html', 14, 5, ['The servings on the page could not be read.']],
  ['35.html', 15, 8, []],
  ['36.html', 4, 7, []],
  ['37.html', 17, 6, []],
  ['38.html', 22, 12, []],
  ['39.html', 10, 9, []],
  ['40.html', 14, 6, []],
  ['41.html', 9, 2, []],
  ['42.html', 18, 16, []],
  ['43.html', 8, 5, []],
];

const ROWS2: Row[] = [
  ['01.html', 11, 2, []],
  ['02.html', 10, 4, []],
  ['03.html', 15, 13, []],
  ['04.html', 17, 2, []],
  ['05.html', 12, 5, []],
  ['06.html', 10, 3, []],
  ['07.html', 6, 2, []],
  ['08.html', 16, 5, []],
  ['09.html', 19, 7, []],
  ['10.html', 19, 11, []],
  ['11.html', 10, 8, []],
  ['12.html', 6, 15, ['No times found on the page.']],
  ['13.html', 14, 8, []],
  ['14.html', 20, 14, []],
  ['15.html', 12, 9, ['No times found on the page.']],
  ['16.html', 13, 5, []],
  ['17.html', 22, 24, []],
  ['18.html', 19, 8, []],
  ['19.html', 11, 7, []],
  ['20.html', 12, 7, []],
  ['21.html', 5, 6, []],
  ['22.html', 17, 5, ['No servings found.', 'No times found on the page.']],
  ['23.html', 20, 14, []],
  ['24.html', 19, 6, []],
  ['25.html', 12, 7, []],
  ['26.html', 10, 6, []],
  ['27.html', 10, 5, []],
  ['28.html', 8, 9, []],
  ['29.html', 10, 3, []],
  ['30.html', 17, 9, []],
  ['31.html', 12, 4, ['Only a total time was found. It is used as active time.']],
  ['32.html', 20, 11, []],
  ['33.html', 8, 7, []],
  ['34.html', 10, 12, []],
  ['35.html', 6, 9, []],
  ['36.html', 11, 6, []],
  ['37.html', 9, 1, []],
  ['38.html', 13, 9, []],
  ['39.html', 15, 11, []],
  ['40.html', 11, 12, []],
  ['41.html', 13, 4, []],
  ['42.html', 6, 3, []],
  ['43.html', 13, 11, []],
  ['44.html', 18, 5, []],
  ['45.html', 6, 4, []],
];

describe.each([
  ['first batch', DIR, ROWS],
  ['second batch', DIR2, ROWS2],
] as const)('real recipe page structures, %s', (_name, dir, rows) => {
  it('lists every page in the folder', () => {
    const files = readdirSync(dir).filter((name) => name.endsWith('.html'));
    expect(files.sort()).toEqual(rows.map(([file]) => file));
  });

  it.each(rows)(
    '%s reads as a recipe with the right counts',
    (file, ingredients, steps, warnings) => {
      const html = readFileSync(join(dir, file), 'utf8');
      const recipe = extractRecipeFromHtml(html, 'https://example.com/');
      expect(recipe).not.toBeNull();
      expect(recipe?.ingredients).toHaveLength(ingredients);
      expect(recipe?.steps).toHaveLength(steps);
      expect(recipe?.warnings).toEqual(warnings);
    },
  );

  it('keeps no real address or site name in any page', () => {
    for (const [file] of rows) {
      const html = readFileSync(join(dir, file), 'utf8');
      const addresses = html.match(/https?:[^"\s<]*|www\./g) ?? [];
      for (const address of addresses) expect(address, file).toMatch(/^https:\/\/example\.com/);
    }
  });
});
