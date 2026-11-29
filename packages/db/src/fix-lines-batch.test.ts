import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user } from './rls';

const INSUFFICIENT_PRIVILEGE = '42501';
const NO_DATA_FOUND = 'P0002';
const INVALID_PARAMETER = '22023';

const ids = {
  editor: '00000000-0000-4000-8000-00000000000e',
  outsider: '00000000-0000-4000-8000-000000000000',
  recipe: '10000000-0000-4000-8000-000000000001',
  onion: '20000000-0000-4000-8000-000000000002',
  flagged: '50000000-0000-4000-8000-000000000001',
  flagged2: '50000000-0000-4000-8000-000000000002',
  clean: '50000000-0000-4000-8000-000000000003',
  newWording: '50000000-0000-4000-8000-000000000004',
};

const fix = (lineId: string, text = '2 onions') => ({
  line_id: lineId,
  reading: {
    quantity: 2,
    quantity_max: null,
    unit: null,
    note: null,
    canonical_ingredient_id: ids.onion,
  },
  correction: {
    parsed: { quantity: 2, unit: null, item: 'x', flagReasons: ['alternative'] },
    parser_version: '8',
    flag_reasons: ['alternative'],
  },
  original_text: text,
  item: 'onion',
});

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of [ids.editor, ids.outsider]) await createAuthUser(db, id);
}, 60_000);

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await db.exec(`
    truncate public.members, public.recipes, public.canonical_ingredients,
      public.parse_corrections cascade;
  `);
  await db.query(`insert into public.members (user_id, role) values ($1, 'editor')`, [ids.editor]);
  await db.query(`insert into public.recipes (id, title) values ($1, 'Open recipe')`, [ids.recipe]);
  await db.query(`insert into public.canonical_ingredients (id, name) values ($1, 'onion')`, [
    ids.onion,
  ]);
  await db.query(
    `insert into public.recipe_ingredients
       (id, recipe_id, position, original_text, needs_review, flag_only_unmatched, item)
     values ($1, $5, 0, '2 onions or shallots', true, false, 'onions or shallots'),
            ($2, $5, 1, '1 leek or two', true, false, 'leek or two'),
            ($3, $5, 2, '1 carrot', false, false, 'carrot'),
            ($4, $5, 3, 'some mace', true, true, 'mace')`,
    [ids.flagged, ids.flagged2, ids.clean, ids.newWording, ids.recipe],
  );
});

const call = (actor: Parameters<typeof queryAs>[1], fixes: unknown) =>
  queryAs(db, actor, 'select public.fix_lines_batch($1::jsonb) as v', [JSON.stringify(fixes)]);

async function line(id: string) {
  const { rows } = await db.query<{
    original_text: string;
    item: string | null;
    needs_review: boolean;
    fixed_at: string | null;
    canonical_ingredient_id: string | null;
  }>(
    `select original_text, item, needs_review, fixed_at, canonical_ingredient_id
     from public.recipe_ingredients where id = $1`,
    [id],
  );
  return rows[0]!;
}

const corrections = async () =>
  (await db.query<{ n: number }>('select count(*)::int as n from public.parse_corrections'))
    .rows[0]!.n;

describe('fix_lines_batch', () => {
  it('fixes flagged lines: reading, text, item, flag, and one record each', async () => {
    const result = await call(user(ids.editor), [fix(ids.flagged), fix(ids.flagged2, '1 leek')]);
    expect((result.rows[0] as { v: number }).v).toBe(2);
    const first = await line(ids.flagged);
    expect(first).toMatchObject({
      original_text: '2 onions',
      item: 'onion',
      needs_review: false,
      canonical_ingredient_id: ids.onion,
    });
    expect(first.fixed_at).not.toBeNull();
    expect(await corrections()).toBe(2);
    const kinds = await db.query<{ kind: string }>('select kind from public.parse_corrections');
    expect(kinds.rows.every((row) => row.kind === 'fixed_reading')).toBe(true);
  });

  it.each([
    ['a line that is not flagged', ids.clean],
    ['a new wording', ids.newWording],
    ['a line that does not exist', '99999999-0000-4000-8000-000000000001'],
  ])('refuses %s and saves nothing', async (_name, id) => {
    await expect(call(user(ids.editor), [fix(ids.flagged), fix(id)])).rejects.toMatchObject({
      code: NO_DATA_FOUND,
    });
    expect((await line(ids.flagged)).needs_review).toBe(true);
    expect(await corrections()).toBe(0);
  });

  it('refuses a line twice in one call', async () => {
    await expect(
      call(user(ids.editor), [fix(ids.flagged), fix(ids.flagged)]),
    ).rejects.toMatchObject({ code: NO_DATA_FOUND });
    expect(await corrections()).toBe(0);
  });

  it('does not see a line for a signed-in person with no member row', async () => {
    await expect(call(user(ids.outsider), [fix(ids.flagged)])).rejects.toMatchObject({
      code: NO_DATA_FOUND,
    });
    expect((await line(ids.flagged)).needs_review).toBe(true);
  });

  it.each([
    ['not an array', { a: 1 }],
    ['empty', []],
    ['51 fixes', Array.from({ length: 51 }, () => fix(ids.flagged))],
    [
      'a missing item',
      [Object.fromEntries(Object.entries(fix(ids.flagged)).filter(([key]) => key !== 'item'))],
    ],
    ['an item over 100', [{ ...fix(ids.flagged), item: 'x'.repeat(101) }]],
    ['no line text', [{ ...fix(ids.flagged), original_text: '' }]],
    ['line text over 300', [{ ...fix(ids.flagged), original_text: 'x'.repeat(301) }]],
  ])('refuses input that is %s', async (_name, fixes) => {
    await expect(call(user(ids.editor), fixes)).rejects.toMatchObject({ code: INVALID_PARAMETER });
  });

  it('is open to authenticated only', async () => {
    await expect(call(anon, [fix(ids.flagged)])).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
    });
    await expect(call(service, [fix(ids.flagged)])).rejects.toMatchObject({
      code: INSUFFICIENT_PRIVILEGE,
    });
  });
});
