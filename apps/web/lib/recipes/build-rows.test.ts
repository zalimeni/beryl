import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseStarterCatalogSql } from '@beryl/core';
import { describe, expect, it } from 'vitest';
import { buildIndex, buildIngredientRows, countFlagged } from './build-rows';

const onion = '20000000-0000-4000-8000-000000000001';
const butter = '20000000-0000-4000-8000-000000000002';

const index = buildIndex([
  { id: onion, name: 'onion', aliases: ['yellow onion'] },
  { id: butter, name: 'butter', aliases: [] },
]);

describe('buildIngredientRows', () => {
  it('returns no rows for blank text', () => {
    expect(buildIngredientRows('', index)).toEqual([]);
    expect(buildIngredientRows('\n  \n', index)).toEqual([]);
  });

  it('builds a matched row with parsed fields', () => {
    expect(buildIngredientRows('2 tbsp butter, softened', index)).toEqual([
      {
        position: 0,
        section: null,
        original_text: '2 tbsp butter, softened',
        quantity: 2,
        quantity_max: null,
        unit: 'tbsp',
        canonical_ingredient_id: butter,
        note: 'softened',
        needs_review: false,
        item: 'butter',
        flag_only_unmatched: false,
      },
    ]);
  });

  it.each([
    ['1 tbsp onion and butter', onion, true],
    ['butter & onion', butter, true],
    ['onion and spice', null, true],
  ])('matches %j by its first ingredient and keeps it flagged', (text, id, flagged) => {
    const [row] = buildIngredientRows(text, index);
    expect(row?.canonical_ingredient_id).toBe(id);
    expect(row?.needs_review).toBe(flagged);
    expect(row?.flag_only_unmatched).toBe(false);
  });

  it('matches through an alias', () => {
    const [row] = buildIngredientRows('1 yellow onion', index);
    expect(row?.canonical_ingredient_id).toBe(onion);
    expect(row?.needs_review).toBe(false);
  });

  it('flags an unmatched item but still builds the row', () => {
    const [row] = buildIngredientRows('1 cup mystery flour', index);
    expect(row).toMatchObject({
      original_text: '1 cup mystery flour',
      canonical_ingredient_id: null,
      needs_review: true,
    });
  });

  it('flags a line the parser is unsure about', () => {
    const [row] = buildIngredientRows('2 tbsp honey or maple syrup', index);
    expect(row?.needs_review).toBe(true);
  });

  it('numbers lines and sets sections, skipping header lines', () => {
    const rows = buildIngredientRows('1 onion\nFor the sauce:\n2 tbsp butter\n\n1 onion', index);
    expect(rows.map((row) => [row.position, row.section, row.original_text])).toEqual([
      [0, null, '1 onion'],
      [1, 'sauce', '2 tbsp butter'],
      [2, 'sauce', '1 onion'],
    ]);
  });

  it('never throws on odd input and keeps every line', () => {
    const text = ['???', '1/0 cup flour', '0 eggs', '3-2 cups milk', '1 onion'].join('\n');
    const rows = buildIngredientRows(text, index);
    expect(rows).toHaveLength(5);
    expect(rows.map((row) => row.original_text)).toEqual(text.split('\n'));
    expect(rows.every((row) => row.quantity === null || row.quantity > 0)).toBe(true);
  });
});

describe('countFlagged', () => {
  it('counts rows that need review', () => {
    const rows = buildIngredientRows('1 onion\n1 cup mystery\n2 tbsp honey or maple syrup', index);
    expect(countFlagged(rows)).toBe(2);
    expect(countFlagged([])).toBe(0);
  });
});

describe('the starter catalog on real2-tune lines', () => {
  const repoRoot = join(__dirname, '../../../..');
  const migration = readFileSync(
    join(repoRoot, 'supabase/migrations/20261116170000_starter_ingredient_catalog.sql'),
    'utf8',
  );
  const catalog = parseStarterCatalogSql(migration).map((entry) => ({
    id: entry.name,
    name: entry.name,
    aliases: entry.aliases,
  }));
  // A tuning set, so it may be read. Never point this at a blind set.
  const lines = (
    JSON.parse(
      readFileSync(join(repoRoot, 'packages/core/testdata/ingredients/real2-tune.json'), 'utf8'),
    ) as { raw: string }[]
  ).map((line) => line.raw);

  it('flags at most 25% of lines', () => {
    const catalogIndex = buildIndex(catalog);
    const rows = lines.flatMap((line) => buildIngredientRows(line, catalogIndex));
    const flagged = countFlagged(rows);
    console.log(`real2-tune: ${flagged} of ${rows.length} lines flagged`);
    expect(flagged / rows.length).toBeLessThanOrEqual(0.25);
    // Pinned. A change to the parser, the flag rule, or the catalog that
    // moves this number should move it on purpose.
    expect([flagged, rows.length]).toEqual([33, 268]);
  });
});

describe('buildIngredientRows with buy-as overrides (#304)', () => {
  const text = '1 head garlic\n1 onion\n1 head garlic';

  it('leaves the buyAs key off when no overrides are given', () => {
    for (const row of buildIngredientRows(text, index)) expect(row).not.toHaveProperty('buyAs');
  });

  it.each([
    ['no overrides', [], [null, null, null]],
    [
      'the first of two equal lines',
      [{ text: '1 head garlic', occurrence: 1, kind: 'pantry' as const }],
      ['pantry', null, null],
    ],
    [
      'the second of two equal lines',
      [{ text: '1 head garlic', occurrence: 2, kind: 'whole' as const }],
      [null, null, 'whole'],
    ],
    [
      'two kinds',
      [
        { text: '1 onion', occurrence: 1, kind: 'measured' as const },
        { text: '1 head garlic', occurrence: 1, kind: 'pantry' as const },
      ],
      ['pantry', 'measured', null],
    ],
    [
      'a line that is no longer there',
      [{ text: '3 shallots', occurrence: 1, kind: 'pantry' as const }],
      [null, null, null],
    ],
  ])('sets buyAs on every row for %s', (_name, overrides, expected) => {
    expect(buildIngredientRows(text, index, overrides).map((r) => r.buyAs)).toEqual(expected);
  });

  it('counts the place by position, as the database does', () => {
    const rows = buildIngredientRows(
      'For the sauce:\n1 head garlic\nFor the base:\n1 head garlic',
      index,
      [{ text: '1 head garlic', occurrence: 2, kind: 'pantry' }],
    );
    expect(rows.map((r) => [r.section, r.buyAs])).toEqual([
      ['sauce', null],
      ['base', 'pantry'],
    ]);
  });
});
