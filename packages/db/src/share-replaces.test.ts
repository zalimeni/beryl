import { hashDeviceToken } from '@beryl/core';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

// Send to Beryl replaces untouched duplicates (issue #359): recipes_begin,
// recipes_ask_replace, recipes_replace_recipe, and the "edited" rule they
// share with import_run_state() and isEdited() in the web app.

const INSUFFICIENT_PRIVILEGE = '42501';
const INVALID_AUTHORIZATION = '28000';
const INVALID_PARAMETER = '22023';
const NOT_FOUND = 'P0002';
const ROLE_REFUSED = 'BR403';

const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  device: '70000000-0000-4000-8000-000000000001',
  shopDevice: '70000000-0000-4000-8000-000000000007',
  onion: '60000000-0000-4000-8000-000000000001',
  carrot: '60000000-0000-4000-8000-000000000002',
};
const TOKEN = `bgs_${'A'.repeat(43)}`;
const SHOP_TOKEN = `bgs_${'S'.repeat(43)}`;
let hash = '';
let shopHash = '';

const URL_A = 'https://recipes.example/soup';
const URL_B = 'https://recipes.example/stew';

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  await createAuthUser(db, ids.admin);
  hash = await hashDeviceToken(TOKEN);
  shopHash = await hashDeviceToken(SHOP_TOKEN);
}, 60_000);

beforeEach(async () => {
  await db.exec(`
    truncate public.members, public.grocery_devices, public.recipes_rate_limits,
      public.recipes, public.attention_items, public.canonical_ingredients,
      public.import_runs cascade;
  `);
  await db.query(`insert into public.members (user_id, role) values ($1, 'admin')`, [ids.admin]);
  await db.query(
    `insert into public.grocery_devices (id, name, token_hash, created_by, purpose) values
       ($1, 'Phone', $2, $3, 'recipes'), ($4, 'Shop phone', $5, $3, 'sync')`,
    [ids.device, hash, ids.admin, ids.shopDevice, shopHash],
  );
  await db.query(
    `insert into public.canonical_ingredients (id, name) values ($1, 'onion'), ($2, 'carrot')`,
    [ids.onion, ids.carrot],
  );
});

afterAll(async () => {
  await db.close();
});

type Outcome<T> = { status: 'ok'; value: T } | { status: 'error'; code: string };

async function run<T = unknown>(
  actor: Actor,
  sql: string,
  params: unknown[] = [],
): Promise<Outcome<T>> {
  try {
    const result = await queryAs<{ v: T }>(db, actor, sql, params);
    return { status: 'ok', value: result.rows[0]?.v as T };
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error) {
      return { status: 'error', code: String((error as { code: unknown }).code) };
    }
    throw error;
  }
}

async function scalar<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<{ v: T }>(sql, params);
  return rows[0]!.v;
}

const line = (text: string, canonical: string, position = 0) => ({
  position,
  section: null,
  original_text: text,
  quantity: 1,
  quantity_max: null,
  unit: null,
  canonical_ingredient_id: canonical,
  note: null,
  needs_review: false,
  item: text.replace(/^\d+ /, ''),
  flag_only_unmatched: false,
});

const RECIPE = {
  title: 'Lentil soup',
  source_name: 'Recipes Example',
  source_url: URL_A,
  servings: 4,
  active_minutes: 30,
  steps: ['Soften the onion.', 'Simmer.'],
};
const ROWS = [line('1 onion', ids.onion)];

/** Save a recipe the way a share does: through recipes_save_recipe. */
async function savedByShare(): Promise<string> {
  const saved = await run<{ id: string }>(
    service,
    'select public.recipes_save_recipe($1, $2, $3) as v',
    [hash, JSON.stringify(RECIPE), JSON.stringify(ROWS)],
  );
  if (saved.status !== 'ok') throw new Error('save failed');
  return saved.value.id;
}

async function begin(urls: string[] = [URL_A]) {
  return run<{ existing: { id: string; title: string; edited: boolean } | null }>(
    service,
    'select public.recipes_begin($1, $2) as v',
    [hash, urls],
  );
}

const replace = (
  id: string,
  recipe: Record<string, unknown> = RECIPE,
  rows: unknown[] = ROWS,
  source: string | null = null,
  urls: string[] = [URL_A],
) =>
  run<{ id: string; title: string; result: string }>(
    service,
    'select public.recipes_replace_recipe($1, $2, $3, $4, $5, $6, $7) as v',
    [hash, id, urls, JSON.stringify(recipe), JSON.stringify(rows), URL_A, source],
  );

// Work a person does that makes a recipe edited, one signal each.
const EDITS: Array<[string, (id: string) => Promise<void>]> = [
  [
    'a later editor save',
    async (id) => {
      await db.query(
        `update public.recipes set reviewed_at = created_at + interval '1 minute' where id = $1`,
        [id],
      );
    },
  ],
  [
    'a correction',
    async (id) => {
      await db.query(
        `insert into public.parse_corrections
           (recipe_ingredient_id, original_text, parser_version, parsed, kind)
         select ri.id, ri.original_text, '1', '{}'::jsonb, 'line_edited'
         from public.recipe_ingredients ri where ri.recipe_id = $1`,
        [id],
      );
    },
  ],
  [
    'a fixed line',
    async (id) => {
      await db.query(`update public.recipe_ingredients set fixed_at = now() where recipe_id = $1`, [
        id,
      ]);
    },
  ],
];

describe('the edited rule', () => {
  it('is false for a recipe saved once, with reviewed off or on', async () => {
    const id = await savedByShare();
    expect(await scalar('select public.recipe_is_edited($1) as v', [id])).toBe(false);
    // A link import: the first save is an editor save, and sets both in one transaction.
    await db.query(`update public.recipes set reviewed_at = created_at where id = $1`, [id]);
    expect(await scalar('select public.recipe_is_edited($1) as v', [id])).toBe(false);
  });

  it.each(EDITS)('is true after %s, and import_run_state agrees', async (_name, edit) => {
    const id = await savedByShare();
    await run(service, 'select public.recipes_record_import($1, $2) as v', [hash, id]);
    const runId = await scalar<string>('select id as v from public.import_runs');
    const state = () =>
      scalar<string>('select state as v from public.import_run_state($1)', [runId]);
    expect(await state()).toBe('untouched');
    await edit(id);
    expect(await scalar('select public.recipe_is_edited($1) as v', [id])).toBe(true);
    expect(await state()).toBe('edited');
  });

  it('is null for a recipe that does not exist', async () => {
    expect(await scalar('select public.recipe_is_edited(gen_random_uuid()) as v')).toBeNull();
  });
});

describe('recipes_begin', () => {
  it.each(EDITS)('reports edited after %s', async (_name, edit) => {
    const id = await savedByShare();
    expect((await begin()).status === 'ok' && (await begin())).toMatchObject({
      value: { existing: { id, edited: false } },
    });
    await edit(id);
    expect(await begin()).toMatchObject({ value: { existing: { id, edited: true } } });
  });
});

describe('recipes_replace_recipe', () => {
  const NEW_RECIPE = { ...RECIPE, title: 'Red lentil soup', servings: 6, steps: ['Simmer.'] };
  const NEW_ROWS = [line('1 onion', ids.onion), line('2 carrots', ids.carrot, 1)];

  it('replaces an untouched recipe and keeps what the household added', async () => {
    const id = await savedByShare();
    await db.query(
      `update public.recipes set notes = 'Less salt', status = 'keep', role = 'prep',
         unattended_minutes = 45, tags = '{quick}', exclude_from_fixtures = true,
         image_path = id::text || '/' || repeat('a', 16) || '.jpg'
       where id = $1`,
      [id],
    );
    const before = await scalar<string>(
      'select reviewed_at::text as v from public.recipes where id = $1',
      [id],
    );
    expect(await replace(id, NEW_RECIPE, NEW_ROWS)).toEqual({
      status: 'ok',
      value: { id, title: 'Red lentil soup', result: 'replaced' },
    });
    const row = await db.query<Record<string, unknown>>(
      `select title, servings, steps, notes, status, role, unattended_minutes, tags,
              exclude_from_fixtures, image_path, reviewed_at::text as reviewed_at
       from public.recipes where id = $1`,
      [id],
    );
    expect(row.rows[0]).toEqual({
      title: 'Red lentil soup',
      servings: 6,
      steps: ['Simmer.'],
      notes: 'Less salt',
      status: 'keep',
      role: 'prep',
      unattended_minutes: 45,
      tags: ['quick'],
      exclude_from_fixtures: true,
      image_path: `${id}/${'a'.repeat(16)}.jpg`,
      reviewed_at: before,
    });
    expect(
      await scalar<number>(
        'select count(*)::int as v from public.recipe_ingredients where recipe_id = $1',
        [id],
      ),
    ).toBe(2);
    // The replace is not an edit: the recipe is still untouched.
    expect(await scalar('select public.recipe_is_edited($1) as v', [id])).toBe(false);
    expect(await scalar<number>('select count(*)::int as v from public.parse_corrections')).toBe(0);
    expect(await scalar<number>('select count(*)::int as v from public.attention_items')).toBe(0);
  });

  it('writes nothing when the page has not changed', async () => {
    const id = await savedByShare();
    const stamp = () =>
      scalar<string>('select updated_at::text as v from public.recipes where id = $1', [id]);
    const before = await stamp();
    expect(await replace(id)).toMatchObject({ value: { result: 'unchanged' } });
    expect(await stamp()).toBe(before);
  });

  it.each([
    ['a title', { ...RECIPE, title: 'Other' }, ROWS],
    ['a line', RECIPE, [line('2 onions', ids.onion)]],
    ['a line match', RECIPE, [line('1 onion', ids.carrot)]],
    ['a step', { ...RECIPE, steps: ['Boil.'] }, ROWS],
  ])('sees a changed %s', async (_name, recipe, rows) => {
    const id = await savedByShare();
    expect(await replace(id, recipe, rows)).toMatchObject({ value: { result: 'replaced' } });
  });

  it.each(EDITS)('asks, and changes nothing, after %s', async (_name, edit) => {
    const id = await savedByShare();
    await edit(id);
    expect(await replace(id, NEW_RECIPE, NEW_ROWS)).toMatchObject({ value: { result: 'asked' } });
    expect(await scalar('select title as v from public.recipes where id = $1', [id])).toBe(
      'Lentil soup',
    );
    const items = await db.query(
      `select kind, recipe_id, detail, resolved_at from public.attention_items`,
    );
    expect(items.rows).toEqual([
      {
        kind: 'import_again',
        recipe_id: id,
        detail: { url: URL_A, reason: 'imported-again', source: 'share' },
        resolved_at: null,
      },
    ]);
  });

  it('files the saved address, not the one the page declared', async () => {
    const id = await savedByShare();
    await EDITS[0]![1](id);
    await run(service, 'select public.recipes_replace_recipe($1, $2, $3, $4, $5, $6) as v', [
      hash,
      id,
      [URL_A],
      JSON.stringify(NEW_RECIPE),
      JSON.stringify(NEW_ROWS),
      'https://evil.example/x',
    ]);
    expect(await scalar("select detail ->> 'url' as v from public.attention_items")).toBe(URL_A);
  });

  it('keeps the steps when the page gives none', async () => {
    const id = await savedByShare();
    const noSteps: Record<string, unknown> = { ...NEW_RECIPE };
    delete noSteps.steps;
    expect(await replace(id, noSteps, NEW_ROWS)).toMatchObject({ value: { result: 'replaced' } });
    expect(await scalar('select steps as v from public.recipes where id = $1', [id])).toEqual(
      RECIPE.steps,
    );
    expect(await replace(id, { ...RECIPE, steps: undefined }, ROWS)).toMatchObject({
      value: { result: 'replaced' },
    });
  });

  it('files one open item per recipe, and a new one once it is resolved', async () => {
    const id = await savedByShare();
    await EDITS[0]![1](id);
    await replace(id, NEW_RECIPE, NEW_ROWS);
    await replace(id, NEW_RECIPE, NEW_ROWS);
    expect(await scalar<number>('select count(*)::int as v from public.attention_items')).toBe(1);
    await db.query(`update public.attention_items set resolved_at = now()`);
    await replace(id, NEW_RECIPE, NEW_ROWS);
    expect(await scalar<number>('select count(*)::int as v from public.attention_items')).toBe(2);
  });

  it('stores the source again, replacing the old one', async () => {
    const id = await savedByShare();
    await run(service, 'select public.recipes_save_source($1, $2, $3, $4) as v', [
      hash,
      id,
      URL_A,
      'old page',
    ]);
    await replace(id, NEW_RECIPE, NEW_ROWS, 'new page');
    expect(
      (
        await db.query(
          'select source_kind, source_url, content from public.recipe_sources where recipe_id = $1',
          [id],
        )
      ).rows,
    ).toEqual([{ source_kind: 'shared', source_url: URL_A, content: 'new page' }]);
  });

  it('adds a source to a recipe that had none, even when the page is unchanged', async () => {
    const id = await savedByShare();
    await replace(id, RECIPE, ROWS, 'the page');
    expect(await scalar<number>('select count(*)::int as v from public.recipe_sources')).toBe(1);
  });

  it('leaves the source alone when none is given, and does not store an asked page', async () => {
    const id = await savedByShare();
    await replace(id, NEW_RECIPE, NEW_ROWS);
    expect(await scalar<number>('select count(*)::int as v from public.recipe_sources')).toBe(0);
    await EDITS[0]![1](id);
    await replace(id, NEW_RECIPE, NEW_ROWS, 'page');
    expect(await scalar<number>('select count(*)::int as v from public.recipe_sources')).toBe(0);
  });

  describe('the import log', () => {
    it('logs a replace as a run of its own and moves the creating row', async () => {
      const id = await savedByShare();
      await run(service, 'select public.recipes_record_import($1, $2) as v', [hash, id]);
      const creator = await scalar<string>('select id as v from public.import_runs');
      await replace(id, NEW_RECIPE, NEW_ROWS);
      const runs = await db.query<{ id: string; source: string; label: string; kind: string }>(
        `select r.id, r.source, r.label, l.kind
         from public.import_runs r join public.import_run_recipes l on l.run_id = r.id
         where l.kind = 'replaced'`,
      );
      expect(runs.rows).toMatchObject([{ source: 'shared', label: 'recipes.example' }]);
      expect(runs.rows[0]!.id).not.toBe(creator);
      const created = await db.query<{ last_run_id: string }>(
        `select last_run_id from public.import_run_recipes where kind = 'created'`,
      );
      expect(created.rows[0]!.last_run_id).toBe(runs.rows[0]!.id);
      // Undo of the creating run now sees the recipe as replaced later.
      expect(await scalar('select state as v from public.import_run_state($1)', [creator])).toBe(
        'replaced_later',
      );
    });

    it('logs nothing for an unchanged page, an asked recipe, or a recipe with no creating row', async () => {
      const id = await savedByShare();
      await run(service, 'select public.recipes_record_import($1, $2) as v', [hash, id]);
      await replace(id);
      expect(
        await scalar<number>(
          `select count(*)::int as v from public.import_run_recipes where kind = 'replaced'`,
        ),
      ).toBe(0);
      await EDITS[0]![1](id);
      await replace(id, NEW_RECIPE, NEW_ROWS);
      expect(await scalar<number>('select count(*)::int as v from public.import_runs')).toBe(1);

      // A recipe from before the log has no creating row.
      await db.query(`delete from public.import_runs`);
      await db.query(`update public.recipes set reviewed_at = null where id = $1`, [id]);
      await replace(id, NEW_RECIPE, NEW_ROWS);
      expect(await scalar('select title as v from public.recipes where id = $1', [id])).toBe(
        'Red lentil soup',
      );
      expect(await scalar<number>('select count(*)::int as v from public.import_runs')).toBe(0);
    });
  });

  describe('refusals', () => {
    it('refuses a recipe that does not have one of the addresses', async () => {
      const id = await savedByShare();
      expect(await replace(id, RECIPE, ROWS, null, [URL_B])).toEqual({
        status: 'error',
        code: NOT_FOUND,
      });
      expect(await replace('00000000-0000-4000-8000-0000000000aa', RECIPE, ROWS)).toEqual({
        status: 'error',
        code: NOT_FOUND,
      });
    });

    it.each([
      ['no title', { ...RECIPE, title: ' ' }],
      ['servings over the limit', { ...RECIPE, servings: 1001 }],
      ['an address that is not http', { ...RECIPE, source_url: 'file:///etc/passwd' }],
    ])('refuses %s', async (_name, recipe) => {
      const id = await savedByShare();
      expect(await replace(id, recipe)).toEqual({ status: 'error', code: INVALID_PARAMETER });
    });

    it('refuses too many lines, an empty or long source, and more than 8 addresses', async () => {
      const id = await savedByShare();
      const many = Array.from({ length: 301 }, (_, i) => line(`${i} onion`, ids.onion, i));
      expect(await replace(id, RECIPE, many)).toEqual({
        status: 'error',
        code: INVALID_PARAMETER,
      });
      expect(await replace(id, RECIPE, ROWS, '')).toEqual({
        status: 'error',
        code: INVALID_PARAMETER,
      });
      expect(await replace(id, RECIPE, ROWS, 'a'.repeat(100_001))).toEqual({
        status: 'error',
        code: INVALID_PARAMETER,
      });
      const nine = Array.from({ length: 9 }, (_, i) => `https://a.example/${i}`);
      expect(await replace(id, RECIPE, ROWS, null, nine)).toEqual({
        status: 'error',
        code: INVALID_PARAMETER,
      });
    });
  });
});

describe('recipes_ask_replace', () => {
  const ask = (id: string, urls: string[] = [URL_A], token = hash) =>
    run<{ recorded: boolean; reason?: string }>(
      service,
      'select public.recipes_ask_replace($1, $2, $3::text[]) as v',
      [token, id, urls],
    );

  it('files the item for an edited recipe, once, with the saved address', async () => {
    const id = await savedByShare();
    await EDITS[0]![1](id);
    expect(await ask(id, [URL_B, URL_A])).toEqual({ status: 'ok', value: { recorded: true } });
    expect(await ask(id)).toEqual({ status: 'ok', value: { recorded: false, reason: 'open' } });
    expect(await scalar<number>('select count(*)::int as v from public.attention_items')).toBe(1);
    expect(await scalar("select detail ->> 'url' as v from public.attention_items")).toBe(URL_A);
  });

  it('files nothing for an untouched recipe', async () => {
    const id = await savedByShare();
    expect(await ask(id)).toEqual({ status: 'ok', value: { recorded: false, reason: 'none' } });
    expect(await scalar<number>('select count(*)::int as v from public.attention_items')).toBe(0);
  });

  it('refuses a recipe that does not have one of the addresses, or does not exist', async () => {
    const id = await savedByShare();
    await EDITS[0]![1](id);
    expect(await ask(id, [URL_B])).toEqual({ status: 'error', code: NOT_FOUND });
    expect(await ask('00000000-0000-4000-8000-0000000000aa')).toEqual({
      status: 'error',
      code: NOT_FOUND,
    });
    expect(await scalar<number>('select count(*)::int as v from public.attention_items')).toBe(0);
  });

  describe('after Keep mine', () => {
    const HASH_A = 'a'.repeat(64);
    const HASH_B = 'b'.repeat(64);
    const askWith = (id: string, pageHash: string | null) =>
      run<{ recorded: boolean }>(
        service,
        'select public.recipes_ask_replace($1, $2, $3::text[], $4) as v',
        [hash, id, [URL_A], pageHash],
      );
    const keepMine = () =>
      db.query(
        `update public.attention_items
         set resolved_at = now(), detail = detail || '{"resolution":"kept"}'::jsonb
         where resolved_at is null`,
      );
    const replaced = () =>
      db.query(`update public.attention_items set resolved_at = now() where resolved_at is null`);
    const itemCount = () => scalar<number>('select count(*)::int as v from public.attention_items');

    it('stores the fingerprint on the item', async () => {
      const id = await savedByShare();
      await EDITS[0]![1](id);
      expect(await askWith(id, HASH_A)).toEqual({ status: 'ok', value: { recorded: true } });
      expect(await scalar("select detail ->> 'page_hash' as v from public.attention_items")).toBe(
        HASH_A,
      );
    });

    it('stays quiet while the page is the same, and asks again when it changes', async () => {
      const id = await savedByShare();
      await EDITS[0]![1](id);
      await askWith(id, HASH_A);
      await keepMine();
      expect(await askWith(id, HASH_A)).toEqual({
        status: 'ok',
        value: { recorded: false, reason: 'kept' },
      });
      expect(await itemCount()).toBe(1);
      expect(await askWith(id, HASH_B)).toEqual({ status: 'ok', value: { recorded: true } });
      await keepMine();
      // Compared with the latest item only: back to the first page is a change.
      expect(await askWith(id, HASH_A)).toEqual({ status: 'ok', value: { recorded: true } });
    });

    it('asks again after Replace or a plain resolve, with the same fingerprint', async () => {
      const id = await savedByShare();
      await EDITS[0]![1](id);
      await askWith(id, HASH_A);
      await replaced();
      expect(await askWith(id, HASH_A)).toEqual({ status: 'ok', value: { recorded: true } });
    });

    it('says why nothing was filed when an item is open already', async () => {
      const id = await savedByShare();
      await EDITS[0]![1](id);
      await askWith(id, HASH_A);
      expect(await askWith(id, HASH_A)).toEqual({
        status: 'ok',
        value: { recorded: false, reason: 'open' },
      });
    });

    it('asks again when there is no fingerprint now, or none on the kept item', async () => {
      const id = await savedByShare();
      await EDITS[0]![1](id);
      await askWith(id, null);
      await keepMine();
      expect(await askWith(id, HASH_A)).toEqual({ status: 'ok', value: { recorded: true } });
      await keepMine();
      expect(await askWith(id, null)).toEqual({ status: 'ok', value: { recorded: true } });
    });

    it('refuses a fingerprint that is not 64 hex characters', async () => {
      const id = await savedByShare();
      await EDITS[0]![1](id);
      expect(await askWith(id, 'xyz')).toEqual({ status: 'error', code: INVALID_PARAMETER });
      expect(await itemCount()).toBe(0);
    });
  });

  it('refuses no addresses, and more than 8', async () => {
    const id = await savedByShare();
    const nine = Array.from({ length: 9 }, (_, i) => `https://a.example/${i}`);
    for (const urls of [[], nine]) {
      expect(await ask(id, urls)).toEqual({ status: 'error', code: INVALID_PARAMETER });
    }
  });
});

describe('who may call them', () => {
  const CALLS: Array<[string, string, (h: string) => unknown[]]> = [
    [
      'recipes_ask_replace',
      'select public.recipes_ask_replace($1, gen_random_uuid(), array[$2]::text[]) as v',
      (h) => [h, URL_A],
    ],
    [
      'recipes_replace_recipe',
      `select public.recipes_replace_recipe($1, gen_random_uuid(), array[$2]::text[], '{"title":"x"}'::jsonb, '[]'::jsonb) as v`,
      (h) => [h, URL_A],
    ],
  ];

  it.each(CALLS)('%s is closed to anon and signed-in members', async (_name, sql, args) => {
    for (const actor of [anon, user(ids.admin)]) {
      expect(await run(actor, sql, args(hash))).toEqual({
        status: 'error',
        code: INSUFFICIENT_PRIVILEGE,
      });
    }
  });

  it.each(CALLS)('%s runs the device check first', async (_name, sql, args) => {
    expect(await run(service, sql, args('0'.repeat(64)))).toEqual({
      status: 'error',
      code: INVALID_AUTHORIZATION,
    });
    expect(await run(service, sql, args('zz'))).toEqual({
      status: 'error',
      code: INVALID_AUTHORIZATION,
    });
    expect(await run(service, sql, args(shopHash))).toEqual({
      status: 'error',
      code: ROLE_REFUSED,
    });
  });

  it('keeps recipe_is_edited and the item helper closed to every API role', async () => {
    for (const actor of [anon, user(ids.admin), service]) {
      expect(await run(actor, 'select public.recipe_is_edited(gen_random_uuid()) as v')).toEqual({
        status: 'error',
        code: INSUFFICIENT_PRIVILEGE,
      });
      expect(
        await run(
          actor,
          `select public.recipes_file_replace_item(gen_random_uuid(), 'https://a.example') as v`,
        ),
      ).toEqual({ status: 'error', code: INSUFFICIENT_PRIVILEGE });
    }
  });

  it('refuses a member whose issuer is no longer one', async () => {
    const other = '00000000-0000-4000-8000-0000000000b0';
    await createAuthUser(db, other);
    await db.query(`insert into public.members (user_id, role) values ($1, 'admin')`, [other]);
    await db.query(`delete from public.members where user_id = $1`, [ids.admin]);
    const [, sql, args] = CALLS[0]!;
    expect(await run(service, sql, args(hash))).toEqual({ status: 'error', code: ROLE_REFUSED });
  });
});

describe('a recipe the connector changed (edited_at)', () => {
  it('is asked about on a re-share, never replaced', async () => {
    const id = await savedByShare();
    await db.query('update public.recipes set edited_at = now() where id = $1', [id]);
    expect(await begin()).toMatchObject({ value: { existing: { id, edited: true } } });
    expect(await replace(id, { ...RECIPE, title: 'From the page' })).toMatchObject({
      value: { result: 'asked' },
    });
    expect(await scalar('select title as v from public.recipes where id = $1', [id])).toBe(
      'Lentil soup',
    );
  });
});
