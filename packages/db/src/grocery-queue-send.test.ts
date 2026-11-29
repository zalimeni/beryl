import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, asActor, createAuthUser, queryAs, service, user, type Actor } from './rls';

// Tests for 20261122180000_grocery_queue_send.sql (issue #296).

const INSUFFICIENT_PRIVILEGE = '42501';
const INVALID_PARAMETER = '22023';
const FOREIGN_KEY_VIOLATION = '23503';

// Fixed ids keep the fixtures readable. They are random, not real users.
const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  outsider: '00000000-0000-4000-8000-000000000000',
  device: '70000000-0000-4000-8000-000000000001',
  recipeA: '90000000-0000-4000-8000-000000000001',
  recipeB: '90000000-0000-4000-8000-000000000002',
  missingRecipe: '90000000-0000-4000-8000-0000000000ff',
  onion: 'a0000000-0000-4000-8000-000000000001',
  milk: 'a0000000-0000-4000-8000-000000000002',
  cumin: 'a0000000-0000-4000-8000-000000000003',
  missingIngredient: 'a0000000-0000-4000-8000-0000000000ff',
};

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of [ids.admin, ids.editor, ids.outsider]) await createAuthUser(db, id);
}, 60_000);

afterAll(async () => {
  await db.close();
});

// Runs as the owner, which bypasses RLS.
beforeEach(async () => {
  await db.exec(`
    truncate public.members, public.grocery_devices, public.grocery_queue,
      public.grocery_purchases, public.recipes, public.canonical_ingredients cascade;
  `);
  await db.query(
    `insert into public.members (user_id, role) values ($1, 'admin'), ($2, 'editor')`,
    [ids.admin, ids.editor],
  );
  await db.query(
    `insert into public.grocery_devices (id, name, token_hash, created_by, purpose)
     values ($1, 'Test phone', $2, $3, 'sync')`,
    [ids.device, 'a'.repeat(64), ids.admin],
  );
  await db.query(`insert into public.recipes (id, title) values ($1, 'Chilli'), ($2, 'Dal')`, [
    ids.recipeA,
    ids.recipeB,
  ]);
  await db.query(
    `insert into public.canonical_ingredients (id, name)
     values ($1, 'onion'), ($2, 'milk'), ($3, 'cumin')`,
    [ids.onion, ids.milk, ids.cumin],
  );
});

type Entry = Record<string, unknown>;

/** A valid entry. Override fields to change it. */
function entry(overrides: Entry = {}): Entry {
  return {
    canonicalIngredientId: ids.onion,
    itemNorm: 'onion',
    title: 'Onion',
    buyAs: 'measured',
    amountText: '3',
    amounts: [{ quantity: 3, unit: null }],
    recipeIds: [ids.recipeA],
    ...overrides,
  };
}

interface Sent {
  queued: number;
  merged: number;
  skipped: number;
}

async function send(lines: unknown, actor: Actor = user(ids.editor)): Promise<Sent> {
  const result = await queryAs<{ r: Sent }>(
    db,
    actor,
    `select public.grocery_queue_send($1::jsonb) as r`,
    [JSON.stringify(lines)],
  );
  return result.rows[0]!.r;
}

async function errorCode(run: Promise<unknown>): Promise<string> {
  try {
    await run;
  } catch (error) {
    return String((error as { code?: unknown }).code);
  }
  return 'none';
}

async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows;
}

interface Line {
  id: string;
  title: string;
  status: string;
  buy_as: string | null;
  amount_text: string | null;
  amounts: unknown;
  url_path: string | null;
  canonical_ingredient_id: string | null;
  item_norm: string | null;
  created_by: string | null;
}

const lines = () =>
  rows<Line>(
    `select id, title, status::text, buy_as::text, amount_text, amounts, url_path,
            canonical_ingredient_id, item_norm, created_by
     from public.grocery_queue order by created_at, id`,
  );

const links = () =>
  rows<{ queue_id: string; recipe_id: string }>(
    `select queue_id, recipe_id from public.grocery_queue_recipes order by queue_id, recipe_id`,
  );

/** An open line, as a send or a phone would have left it. */
async function seedLine(
  status: 'pending' | 'claimed' | 'on_list' | 'bought' | 'removed',
  fields: Entry = {},
): Promise<string> {
  const f = {
    title: 'Onion',
    canonical_ingredient_id: ids.onion,
    item_norm: 'onion',
    buy_as: 'measured',
    amount_text: '2',
    amounts: [{ quantity: 2, unit: null }],
    ...fields,
  };
  const claimed = status === 'claimed';
  const result = await db.query<{ id: string }>(
    `insert into public.grocery_queue
       (title, canonical_ingredient_id, item_norm, buy_as, amount_text, amounts, status,
        claimed_device_id, claimed_at)
     values ($1, $2, $3, $4::public.grocery_buy_as, $5, $6::jsonb, $7::public.grocery_line_status,
             $8, case when $9 then now() end)
     returning id`,
    [
      f.title,
      f.canonical_ingredient_id,
      f.item_norm,
      f.buy_as,
      f.amount_text,
      JSON.stringify(f.amounts),
      status,
      claimed ? ids.device : null,
      claimed,
    ],
  );
  const id = result.rows[0]!.id;
  await db.query(`insert into public.grocery_queue_recipes (queue_id, recipe_id) values ($1, $2)`, [
    id,
    ids.recipeB,
  ]);
  return id;
}

describe('new lines', () => {
  it.each([
    [
      'one recipe links to the recipe page',
      entry(),
      { buy_as: 'measured', amount_text: '3', url_path: `/recipes/${ids.recipeA}` },
    ],
    [
      'several recipes link to the plan',
      entry({ recipeIds: [ids.recipeA, ids.recipeB] }),
      { buy_as: 'measured', amount_text: '3', url_path: '/plan' },
    ],
    [
      'a repeated recipe id counts once',
      entry({ recipeIds: [ids.recipeA, ids.recipeA] }),
      { buy_as: 'measured', amount_text: '3', url_path: `/recipes/${ids.recipeA}` },
    ],
    [
      'a whole line has no amount',
      entry({
        canonicalIngredientId: ids.milk,
        itemNorm: 'milk',
        title: 'Milk',
        buyAs: 'whole',
        amountText: null,
        amounts: [],
      }),
      { buy_as: 'whole', amount_text: null, url_path: `/recipes/${ids.recipeA}` },
    ],
    [
      'a pantry line can carry an amount',
      entry({
        canonicalIngredientId: ids.cumin,
        itemNorm: 'cumin',
        title: 'Cumin',
        buyAs: 'pantry',
        amountText: '1 tsp',
        amounts: [{ quantity: 1, unit: 'tsp' }],
      }),
      { buy_as: 'pantry', amount_text: '1 tsp', url_path: `/recipes/${ids.recipeA}` },
    ],
    [
      'a line with no catalog ingredient',
      entry({ canonicalIngredientId: null, itemNorm: 'saffron', title: 'Saffron' }),
      { buy_as: 'measured', amount_text: '3', url_path: `/recipes/${ids.recipeA}` },
    ],
  ])('%s', async (_name, input, expected) => {
    expect(await send([input])).toEqual({ queued: 1, merged: 0, skipped: 0 });
    const [line, ...rest] = await lines();
    expect(rest).toEqual([]);
    expect(line).toMatchObject({ status: 'pending', created_by: ids.editor, ...expected });
    expect(line!.title).toBe(input.title);
    expect(line!.item_norm).toBe(input.itemNorm);
    expect(line!.canonical_ingredient_id).toBe(input.canonicalIngredientId);
    expect(line!.amounts).toEqual(input.amounts);
    const recipes = [...new Set(input.recipeIds as string[])].sort();
    expect((await links()).map((l) => l.recipe_id)).toEqual(recipes);
    expect((await links()).every((l) => l.queue_id === line!.id)).toBe(true);
  });

  it('queues many lines in one call', async () => {
    const result = await send([
      entry(),
      entry({
        canonicalIngredientId: ids.milk,
        itemNorm: 'milk',
        title: 'Milk',
        buyAs: 'whole',
        amountText: null,
        amounts: [],
      }),
    ]);
    expect(result).toEqual({ queued: 2, merged: 0, skipped: 0 });
    expect((await lines()).map((l) => l.title).sort()).toEqual(['Milk', 'Onion']);
  });

  it('accepts an admin as well as an editor, and an empty list', async () => {
    expect(await send([entry()], user(ids.admin))).toEqual({ queued: 1, merged: 0, skipped: 0 });
    expect((await lines())[0]!.created_by).toBe(ids.admin);
    expect(await send([])).toEqual({ queued: 0, merged: 0, skipped: 0 });
  });

  it('accepts 200 lines', async () => {
    const many = Array.from({ length: 200 }, (_, i) =>
      entry({ canonicalIngredientId: null, itemNorm: `item ${i}`, title: `Item ${i}` }),
    );
    expect(await send(many)).toEqual({ queued: 200, merged: 0, skipped: 0 });
  });
});

describe('whole and pantry lines that are already open', () => {
  const whole = (extra: Entry = {}) =>
    entry({
      canonicalIngredientId: ids.milk,
      itemNorm: 'milk',
      title: 'Milk',
      buyAs: 'whole',
      amountText: null,
      amounts: [],
      recipeIds: [ids.recipeA],
      ...extra,
    });
  const pantry = (extra: Entry = {}) =>
    entry({
      canonicalIngredientId: ids.cumin,
      itemNorm: 'cumin',
      title: 'Cumin',
      buyAs: 'pantry',
      amountText: null,
      amounts: [{ quantity: 1, unit: 'tsp' }],
      ...extra,
    });
  const seedFor = (kind: 'whole' | 'pantry', status: 'pending' | 'claimed' | 'on_list') =>
    seedLine(status, {
      title: kind === 'whole' ? 'Milk' : 'Cumin',
      canonical_ingredient_id: kind === 'whole' ? ids.milk : ids.cumin,
      item_norm: kind === 'whole' ? 'milk' : 'cumin',
      buy_as: kind,
      amount_text: null,
      amounts: [],
    });

  it.each([
    ['whole', 'pending'],
    ['whole', 'claimed'],
    ['whole', 'on_list'],
    ['pantry', 'pending'],
    ['pantry', 'claimed'],
    ['pantry', 'on_list'],
  ] as const)('a %s line is skipped when one is %s', async (kind, status) => {
    const id = await seedFor(kind, status);
    const input = kind === 'whole' ? whole() : pantry();
    expect(await send([input])).toEqual({ queued: 0, merged: 0, skipped: 1 });
    expect(await lines()).toHaveLength(1);
    // The recipe is linked to the open line.
    expect((await links()).map((l) => [l.queue_id, l.recipe_id])).toEqual(
      [
        [id, ids.recipeA],
        [id, ids.recipeB],
      ].sort((a, b) => a[1]!.localeCompare(b[1]!)),
    );
  });

  it('skips a pantry line even when the new one carries an amount', async () => {
    await seedFor('pantry', 'on_list');
    expect(await send([pantry({ amountText: '1 tsp' })])).toEqual({
      queued: 0,
      merged: 0,
      skipped: 1,
    });
    expect(await lines()).toHaveLength(1);
  });

  it('skips a line with no catalog ingredient by its item_norm', async () => {
    await seedLine('on_list', {
      title: 'Saffron',
      canonical_ingredient_id: null,
      item_norm: 'saffron',
      buy_as: 'whole',
      amount_text: null,
      amounts: [],
    });
    const input = whole({ canonicalIngredientId: null, itemNorm: 'saffron', title: 'Saffron' });
    expect(await send([input])).toEqual({ queued: 0, merged: 0, skipped: 1 });
    expect(await send([whole({ canonicalIngredientId: null, itemNorm: 'turmeric' })])).toEqual({
      queued: 1,
      merged: 0,
      skipped: 0,
    });
  });

  it.each(['bought', 'removed'] as const)('a %s line does not count as open', async (status) => {
    await seedLine(status, {
      title: 'Milk',
      canonical_ingredient_id: ids.milk,
      item_norm: 'milk',
      buy_as: 'whole',
      amount_text: null,
      amounts: [],
    });
    expect(await send([whole()])).toEqual({ queued: 1, merged: 0, skipped: 0 });
  });

  it('adds the recipe to a pending line and points it to the plan', async () => {
    const id = await seedFor('whole', 'pending');
    await db.query(`update public.grocery_queue set url_path = $1 where id = $2`, [
      `/recipes/${ids.recipeB}`,
      id,
    ]);
    await send([whole()]);
    expect((await lines())[0]!.url_path).toBe('/plan');
  });

  it('leaves the link of a line a phone already has', async () => {
    const id = await seedFor('whole', 'on_list');
    await db.query(`update public.grocery_queue set url_path = $1 where id = $2`, [
      `/recipes/${ids.recipeB}`,
      id,
    ]);
    await send([whole()]);
    expect((await lines())[0]!.url_path).toBe(`/recipes/${ids.recipeB}`);
  });

  it('does not skip a line of another kind', async () => {
    await seedFor('pantry', 'pending');
    const input = pantry({ buyAs: 'whole', amountText: null, amounts: [] });
    expect(await send([input])).toEqual({ queued: 1, merged: 0, skipped: 0 });
  });
});

describe('measured lines', () => {
  it('merges into a pending line: amounts replaced, recipe added', async () => {
    const id = await seedLine('pending');
    const merged = entry({
      amountText: '5',
      amounts: [{ quantity: 5, unit: null }],
      mergeInto: id,
    });
    expect(await send([merged])).toEqual({ queued: 0, merged: 1, skipped: 0 });
    const [line, ...rest] = await lines();
    expect(rest).toEqual([]);
    expect(line).toMatchObject({
      id,
      status: 'pending',
      amount_text: '5',
      amounts: [{ quantity: 5, unit: null }],
      url_path: '/plan',
    });
    expect((await links()).map((l) => l.recipe_id).sort()).toEqual([ids.recipeA, ids.recipeB]);
  });

  it.each(['claimed', 'on_list'] as const)(
    'queues a new line when the old one is %s',
    async (status) => {
      const id = await seedLine(status);
      const input = entry({ amountText: '3', mergeInto: id });
      expect(await send([input])).toEqual({ queued: 1, merged: 0, skipped: 0 });
      const all = await lines();
      expect(all).toHaveLength(2);
      // The line a phone has is untouched.
      expect(all.find((l) => l.id === id)).toMatchObject({ amount_text: '2', status });
      expect(all.find((l) => l.id !== id)).toMatchObject({ amount_text: '3', status: 'pending' });
      const fresh = all.find((l) => l.id !== id)!;
      // The new line links to this send's recipe only; the old line keeps its own.
      expect((await links()).map((l) => [l.queue_id, l.recipe_id]).sort()).toEqual(
        [
          [id, ids.recipeB],
          [fresh.id, ids.recipeA],
        ].sort(),
      );
    },
  );

  it.each([
    ['without mergeInto', {}],
    ['with a null mergeInto', { mergeInto: null }],
    ['with a mergeInto that does not exist', { mergeInto: ids.missingRecipe }],
  ])('queues a new line %s, even next to a pending one', async (_name, extra) => {
    await seedLine('pending');
    expect(await send([entry(extra)])).toEqual({ queued: 1, merged: 0, skipped: 0 });
    expect(await lines()).toHaveLength(2);
  });

  it('does not merge into a pending line of another ingredient', async () => {
    const other = await seedLine('pending', {
      title: 'Milk',
      canonical_ingredient_id: ids.milk,
      item_norm: 'milk',
    });
    expect(await send([entry({ mergeInto: other })])).toEqual({
      queued: 1,
      merged: 0,
      skipped: 0,
    });
    expect((await lines()).find((l) => l.id === other)!.amount_text).toBe('2');
  });

  it('merges a line with no catalog ingredient by its item_norm', async () => {
    const id = await seedLine('pending', {
      title: 'Saffron',
      canonical_ingredient_id: null,
      item_norm: 'saffron',
    });
    const input = entry({
      canonicalIngredientId: null,
      itemNorm: 'saffron',
      title: 'Saffron',
      mergeInto: id,
    });
    expect(await send([input])).toEqual({ queued: 0, merged: 1, skipped: 0 });
  });

  it('ignores mergeInto on a whole line', async () => {
    const id = await seedLine('pending', { buy_as: 'whole', amount_text: null, amounts: [] });
    const input = entry({ buyAs: 'whole', amountText: null, amounts: [], mergeInto: id });
    expect(await send([input])).toEqual({ queued: 0, merged: 0, skipped: 1 });
  });
});

describe('the same send twice', () => {
  const whole = entry({
    canonicalIngredientId: ids.milk,
    itemNorm: 'milk',
    title: 'Milk',
    buyAs: 'whole',
    amountText: null,
    amounts: [],
  });
  const pantry = entry({
    canonicalIngredientId: ids.cumin,
    itemNorm: 'cumin',
    title: 'Cumin',
    buyAs: 'pantry',
    amountText: '1 tsp',
  });

  it('gives skipped, not a second whole or pantry line', async () => {
    expect(await send([whole, pantry])).toEqual({ queued: 2, merged: 0, skipped: 0 });
    expect(await send([whole, pantry])).toEqual({ queued: 0, merged: 0, skipped: 2 });
    expect(await lines()).toHaveLength(2);
    expect(await links()).toHaveLength(2);
  });

  it('gives merged for a measured line when the caller names the pending one', async () => {
    await send([entry()]);
    const [first] = await lines();
    expect(await send([entry({ mergeInto: first!.id })])).toEqual({
      queued: 0,
      merged: 1,
      skipped: 0,
    });
    expect(await lines()).toHaveLength(1);
  });

  it('skips a duplicate inside one send', async () => {
    expect(await send([whole, whole])).toEqual({ queued: 1, merged: 0, skipped: 1 });
    expect(await lines()).toHaveLength(1);
  });
});

describe('who can send', () => {
  it.each([
    ['a person with no members row', user(ids.outsider), INSUFFICIENT_PRIVILEGE],
    [
      'a user who does not exist',
      user('00000000-0000-4000-8000-0000000000dd'),
      INSUFFICIENT_PRIVILEGE,
    ],
    ['anon', anon, INSUFFICIENT_PRIVILEGE],
    ['service_role', service, INSUFFICIENT_PRIVILEGE],
    ['an editor', user(ids.editor), 'none'],
    ['an admin', user(ids.admin), 'none'],
  ])('%s', async (_name, actor, expected) => {
    expect(await errorCode(send([entry()], actor))).toBe(expected);
    expect(await lines()).toHaveLength(expected === 'none' ? 1 : 0);
  });

  it('refuses a non-member before it reads the input', async () => {
    expect(await errorCode(send('nonsense', user(ids.outsider)))).toBe(INSUFFICIENT_PRIVILEGE);
  });

  it('is granted to authenticated only', async () => {
    const [acl] = await rows<{ roles: string[] }>(
      `select coalesce(array_agg(r.rolname::text order by r.rolname), '{}') as roles
       from pg_roles r
       where r.rolname in ('anon', 'authenticated', 'service_role')
         and has_function_privilege(r.rolname, 'public.grocery_queue_send(jsonb)', 'execute')`,
    );
    expect(acl!.roles).toEqual(['authenticated']);
    const [fn] = await rows<{ secdef: boolean; config: string[] | null }>(
      `select prosecdef as secdef, proconfig as config from pg_proc
       where oid = 'public.grocery_queue_send(jsonb)'::regprocedure`,
    );
    expect(fn).toEqual({ secdef: true, config: ['search_path=""'] });
  });

  it('keeps the tables closed to direct writes', async () => {
    expect(
      await errorCode(
        queryAs(db, user(ids.editor), `insert into public.grocery_queue (title) values ('Rice')`),
      ),
    ).toBe(INSUFFICIENT_PRIVILEGE);
  });
});

describe('bad input', () => {
  const tooMany = Array.from({ length: 201 }, () => entry());
  it.each([
    ['null', null],
    ['an object', {}],
    ['a string', 'x'],
    ['201 lines', tooMany],
    ['a line that is not an object', ['x']],
    ['a missing title', [entry({ title: undefined })]],
    ['a blank title', [entry({ title: '  ' })]],
    ['a title of 201 characters', [entry({ title: 'x'.repeat(201) })]],
    ['a title that is a number', [entry({ title: 3 })]],
    ['a missing itemNorm', [entry({ itemNorm: undefined })]],
    ['an itemNorm of 201 characters', [entry({ itemNorm: 'x'.repeat(201) })]],
    ['a missing buyAs', [entry({ buyAs: undefined })]],
    ['a null buyAs', [entry({ buyAs: null })]],
    ['an unknown buyAs', [entry({ buyAs: 'lots' })]],
    ['a canonicalIngredientId that is not a uuid', [entry({ canonicalIngredientId: 'onion' })]],
    ['a canonicalIngredientId that is a number', [entry({ canonicalIngredientId: 7 })]],
    ['an amountText that is a number', [entry({ amountText: 3 })]],
    ['an amountText of 201 characters', [entry({ amountText: 'x'.repeat(201) })]],
    ['a blank amountText', [entry({ amountText: ' ' })]],
    ['an amount on a whole line', [entry({ buyAs: 'whole', amountText: '2' })]],
    ['amounts that is not a list', [entry({ amounts: {} })]],
    ['missing amounts', [entry({ amounts: undefined })]],
    [
      '21 amounts',
      [entry({ amounts: Array.from({ length: 21 }, () => ({ quantity: 1, unit: 'g' })) })],
    ],
    ['an amount that is not an object', [entry({ amounts: [3] })]],
    ['an amount with no quantity', [entry({ amounts: [{ unit: 'g' }] })]],
    ['an amount of zero', [entry({ amounts: [{ quantity: 0, unit: 'g' }] })]],
    ['a negative amount', [entry({ amounts: [{ quantity: -1, unit: 'g' }] })]],
    ['a quantity that is text', [entry({ amounts: [{ quantity: 'two', unit: 'g' }] })]],
    ['a unit that is a number', [entry({ amounts: [{ quantity: 1, unit: 4 }] })]],
    ['a unit of 51 characters', [entry({ amounts: [{ quantity: 1, unit: 'x'.repeat(51) }] })]],
    ['missing recipeIds', [entry({ recipeIds: undefined })]],
    ['no recipes', [entry({ recipeIds: [] })]],
    ['recipeIds that is not a list', [entry({ recipeIds: ids.recipeA })]],
    ['a recipe id that is not a uuid', [entry({ recipeIds: ['chilli'] })]],
    ['a recipe id that is a number', [entry({ recipeIds: [1] })]],
    [
      '51 recipes',
      [
        entry({
          recipeIds: Array.from(
            { length: 51 },
            (_, i) => `90000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
          ),
        }),
      ],
    ],
    ['a mergeInto that is not a uuid', [entry({ mergeInto: 'x' })]],
    ['a mergeInto that is a number', [entry({ mergeInto: 1 })]],
  ])('refuses %s with 22023', async (_name, input) => {
    expect(await errorCode(send(input))).toBe(INVALID_PARAMETER);
    expect(await lines()).toEqual([]);
  });

  it('refuses a missing argument', async () => {
    expect(
      await errorCode(
        queryAs(db, user(ids.editor), `select public.grocery_queue_send(null::jsonb)`),
      ),
    ).toBe(INVALID_PARAMETER);
  });

  it.each([
    ['a recipe that does not exist', [entry({ recipeIds: [ids.recipeA, ids.missingRecipe] })]],
    [
      'a catalog ingredient that does not exist',
      [entry({ canonicalIngredientId: ids.missingIngredient })],
    ],
  ])('refuses %s with 23503', async (_name, input) => {
    expect(await errorCode(send(input))).toBe(FOREIGN_KEY_VIOLATION);
    expect(await lines()).toEqual([]);
  });

  it('uses plain messages that name the line', async () => {
    await expect(send([entry(), entry({ title: '' })])).rejects.toMatchObject({
      message: expect.stringMatching(/^Line 2: the title/),
    });
  });
});

describe('one transaction', () => {
  it.each([
    [
      'a recipe that does not exist',
      entry({ recipeIds: [ids.missingRecipe] }),
      FOREIGN_KEY_VIOLATION,
    ],
    ['an invalid amount', entry({ amounts: [{ quantity: -1, unit: null }] }), INVALID_PARAMETER],
  ])('a failure in the last line (%s) leaves no rows', async (_name, bad, code) => {
    await seedLine('pending', {
      title: 'Milk',
      canonical_ingredient_id: ids.milk,
      item_norm: 'milk',
    });
    const before = { lines: await lines(), links: await links() };
    const good = [
      entry({ canonicalIngredientId: null, itemNorm: 'rice', title: 'Rice' }),
      entry({
        canonicalIngredientId: ids.cumin,
        itemNorm: 'cumin',
        title: 'Cumin',
        buyAs: 'pantry',
        amountText: null,
      }),
      // Merges into the seeded line before the failure.
      entry({
        canonicalIngredientId: ids.milk,
        itemNorm: 'milk',
        title: 'Milk',
        mergeInto: before.lines[0]!.id,
        amountText: '9',
      }),
    ];
    expect(await errorCode(send([...good, bad]))).toBe(code);
    expect(await lines()).toEqual(before.lines);
    expect(await links()).toEqual(before.links);
  });
});

describe('stored amounts', () => {
  const unit = (q: number) => ({ quantity: q, unit: 'g' });
  it.each([
    [
      'a whole line stores none',
      entry({ buyAs: 'whole', amountText: null, amounts: [unit(1)] }),
      [],
    ],
    [
      'a pantry line without an amount text stores none',
      entry({ buyAs: 'pantry', amountText: null, amounts: [unit(1)] }),
      [],
    ],
    [
      'a pantry line with an amount text keeps them',
      entry({ buyAs: 'pantry', amountText: '1 g', amounts: [unit(1)] }),
      [unit(1)],
    ],
    [
      'extra keys are dropped',
      entry({ amountText: '1 g', amounts: [{ quantity: 1, unit: 'g', note: 'x', id: 7 }] }),
      [unit(1)],
    ],
    [
      'a missing unit becomes null',
      entry({ amountText: '2', amounts: [{ quantity: 2 }] }),
      [{ quantity: 2, unit: null }],
    ],
    [
      'order is kept',
      entry({ amountText: '1 g + 2 tbsp', amounts: [unit(1), { quantity: 2, unit: 'tbsp' }] }),
      [unit(1), { quantity: 2, unit: 'tbsp' }],
    ],
  ])('%s', async (_name, input, expected) => {
    await send([input]);
    expect((await lines())[0]!.amounts).toEqual(expected);
  });

  it('rebuilds the amounts of a merge', async () => {
    const id = await seedLine('pending');
    await send([
      entry({
        amountText: '5 g',
        amounts: [{ quantity: 5, unit: 'g', extra: true }],
        mergeInto: id,
      }),
    ]);
    expect((await lines())[0]).toMatchObject({ amount_text: '5 g', amounts: [unit(5)] });
  });
});

describe('keys and locks', () => {
  it('holds a transaction advisory lock during the call, not the push key', async () => {
    const held = await queryHeldLocks();
    expect(held.send).toBe(1);
    expect(held.push).toBe(0);
  });

  it('a measured entry naming a pending whole line becomes a new line', async () => {
    const id = await seedLine('pending', { buy_as: 'whole', amount_text: null, amounts: [] });
    expect(await send([entry({ mergeInto: id })])).toEqual({ queued: 1, merged: 0, skipped: 0 });
    const all = await lines();
    expect(all).toHaveLength(2);
    expect(all.find((l) => l.id === id)).toMatchObject({ buy_as: 'whole', amount_text: null });
  });

  it.each([
    ['whole', { buyAs: 'whole', amountText: null, amounts: [] }],
    ['pantry', { buyAs: 'pantry', amountText: null }],
  ])(
    'a %s entry with no catalog id does not match an open catalog line with the same item_norm',
    async (kind, extra) => {
      await seedLine('on_list', { buy_as: kind, amount_text: null, amounts: [] });
      const input = entry({ canonicalIngredientId: null, itemNorm: 'onion', ...extra });
      expect(await send([input])).toEqual({ queued: 1, merged: 0, skipped: 0 });
    },
  );

  it('a measured entry with no catalog id does not merge into a catalog line', async () => {
    const id = await seedLine('pending');
    const input = entry({ canonicalIngredientId: null, itemNorm: 'onion', mergeInto: id });
    expect(await send([input])).toEqual({ queued: 1, merged: 0, skipped: 0 });
    expect((await lines()).find((l) => l.id === id)!.amount_text).toBe('2');
  });
});

/** Count the advisory locks that the call still holds, inside its transaction. */
async function queryHeldLocks(): Promise<{ send: number; push: number }> {
  return asActor(db, user(ids.editor), async (tx) => {
    await tx.query(`select public.grocery_queue_send($1::jsonb)`, [JSON.stringify([entry()])]);
    const count = (name: string) =>
      tx.query<{ n: number }>(
        `select count(*)::int as n from pg_locks
         where locktype = 'advisory' and granted and pid = pg_backend_pid()
           and ((classid::bigint << 32) | objid::bigint) = hashtextextended($1, 0)`,
        [name],
      );
    return {
      send: (await count('public.grocery_queue_send')).rows[0]!.n,
      push: (await count('public.grocery_sync_push_v2')).rows[0]!.n,
    };
  });
}
