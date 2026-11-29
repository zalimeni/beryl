import { hashDeviceToken } from '@beryl/core';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

const INSUFFICIENT_PRIVILEGE = '42501';
const INVALID_AUTHORIZATION = '28000';
const INVALID_PARAMETER = '22023';
// Custom code for "this device may not add recipes". Not 42501.
const ROLE_REFUSED = 'BR403';
const RATE_LIMITED = '53400';

// Fixed ids keep the fixtures readable. They are random, not real users.
const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  former: '00000000-0000-4000-8000-0000000000f0',
  adminDevice: '70000000-0000-4000-8000-000000000001',
  editorDevice: '70000000-0000-4000-8000-000000000002',
  formerDevice: '70000000-0000-4000-8000-000000000004',
  orphanDevice: '70000000-0000-4000-8000-000000000005',
  revokedDevice: '70000000-0000-4000-8000-000000000006',
  shopDevice: '70000000-0000-4000-8000-000000000007',
  onion: '60000000-0000-4000-8000-000000000001',
};

// Made-up tokens with the right shape. Not real tokens.
const tokens = {
  admin: `bgs_${'A'.repeat(43)}`,
  editor: `bgs_${'E'.repeat(43)}`,
  former: `bgs_${'F'.repeat(43)}`,
  orphan: `bgs_${'O'.repeat(43)}`,
  revoked: `bgs_${'R'.repeat(43)}`,
  shop: `bgs_${'S'.repeat(43)}`,
  unknown: `bgs_${'U'.repeat(43)}`,
};
type TokenName = keyof typeof tokens;
const hashes = {} as Record<TokenName, string>;

const URL_A = 'https://recipes.example/soup';

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of [ids.admin, ids.editor, ids.former]) {
    await createAuthUser(db, id);
  }
  for (const name of Object.keys(tokens) as TokenName[]) {
    hashes[name] = await hashDeviceToken(tokens[name]);
  }
}, 60_000);

// Runs as the owner, which bypasses RLS.
beforeEach(async () => {
  await db.exec(`
    truncate public.members, public.grocery_devices, public.recipes_rate_limits,
      public.recipes, public.attention_items, public.canonical_ingredients cascade;
  `);
  // Every issuer starts as a member. Then the former issuer leaves, and
  // the orphan device loses its issuer, as they would in use.
  await db.query(
    `insert into public.members (user_id, role) values
       ($1, 'admin'), ($2, 'editor'), ($3, 'editor')`,
    [ids.admin, ids.editor, ids.former],
  );
  await db.query(
    `insert into public.grocery_devices (id, name, token_hash, created_by, purpose) values
       ($1, 'Admin phone', $2, $3, 'recipes'),
       ($4, 'Editor phone', $5, $6, 'recipes'),
       ($7, 'Former phone', $8, $9, 'recipes'),
       ($10, 'Orphan phone', $11, $3, 'recipes'),
       ($12, 'Old phone', $13, $3, 'recipes'),
       ($14, 'Shop phone', $15, $3, 'sync')`,
    [
      ids.adminDevice,
      hashes.admin,
      ids.admin,
      ids.editorDevice,
      hashes.editor,
      ids.editor,
      ids.formerDevice,
      hashes.former,
      ids.former,
      ids.orphanDevice,
      hashes.orphan,
      ids.revokedDevice,
      hashes.revoked,
      ids.shopDevice,
      hashes.shop,
    ],
  );
  await db.query(`delete from public.members where user_id = $1`, [ids.former]);
  // A device that was revoked: revoking deletes the row, the token is unknown.
  await db.query(`delete from public.grocery_devices where id = $1`, [ids.revokedDevice]);
  await db.query(`update public.grocery_devices set created_by = null where id = $1`, [
    ids.orphanDevice,
  ]);
  await db.query(`insert into public.canonical_ingredients (id, name) values ($1, 'onion')`, [
    ids.onion,
  ]);
  await db.query(
    `insert into public.ingredient_aliases (canonical_ingredient_id, alias) values ($1, 'onions')`,
    [ids.onion],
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

const failed = (code: string) => ({ status: 'error', code });

const begin = (token: TokenName, urls: string[] = [URL_A]) =>
  run<{ existing: { id: string; title: string } | null }>(
    service,
    'select public.recipes_begin($1, $2) as v',
    [hashes[token], urls],
  );

const RECIPE = {
  title: 'Lentil soup',
  source_name: 'Recipes Example',
  source_url: URL_A,
  servings: 4,
  active_minutes: 30,
  steps: ['Soften the onion.', 'Simmer.'],
};

const ROWS = [
  {
    position: 0,
    section: null,
    original_text: '1 onion',
    quantity: 1,
    quantity_max: null,
    unit: null,
    canonical_ingredient_id: ids.onion,
    note: null,
    needs_review: false,
    item: 'onion',
    flag_only_unmatched: false,
  },
];

const save = (
  token: TokenName,
  recipe: Record<string, unknown> = RECIPE,
  rows: unknown[] = ROWS,
  partial = false,
) =>
  run<{ id: string; title: string; already: boolean }>(
    service,
    'select public.recipes_save_recipe($1, $2, $3, $4) as v',
    [hashes[token], JSON.stringify(recipe), JSON.stringify(rows), partial],
  );

const recordFailure = (
  token: TokenName,
  url = URL_A,
  reason = 'no-recipe',
  text: string | null = 'some text',
) =>
  run<{ recorded: boolean }>(
    service,
    'select public.recipes_record_failure($1, $2, $3, $4, $5) as v',
    [hashes[token], url, reason, 'A shared link had no recipe we could read.', text],
  );

async function scalar<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<{ v: T }>(sql, params);
  return rows[0]!.v;
}

// ---------------------------------------------------------------------
// Shape and grants
// ---------------------------------------------------------------------

describe('recipes_rate_limits', () => {
  it('has row-level security on', async () => {
    expect(
      await scalar<boolean>(
        `select relrowsecurity as v from pg_class where oid = 'public.recipes_rate_limits'::regclass`,
      ),
    ).toBe(true);
  });

  it.each([
    ['anon', anon],
    ['authenticated', user(ids.admin)],
    ['service_role', service],
  ])('%s cannot read it', async (_name, actor) => {
    expect(await run(actor, 'select count(*) as v from public.recipes_rate_limits')).toEqual(
      failed(INSUFFICIENT_PRIVILEGE),
    );
  });
});

const FUNCTIONS = [
  ['recipes_begin', `select public.recipes_begin('${'0'.repeat(64)}', '{}') as v`],
  ['recipes_catalog', `select public.recipes_catalog('${'0'.repeat(64)}') as v`],
  [
    'recipes_save_recipe',
    `select public.recipes_save_recipe('${'0'.repeat(64)}', '{}', '[]') as v`,
  ],
  [
    'recipes_record_failure',
    `select public.recipes_record_failure('${'0'.repeat(64)}', 'https://a.example', 'x', 'y') as v`,
  ],
] as const;

describe('function grants', () => {
  it.each(FUNCTIONS)('anon cannot run %s', async (_name, sql) => {
    expect(await run(anon, sql)).toEqual(failed(INSUFFICIENT_PRIVILEGE));
  });

  it.each(FUNCTIONS)('a signed-in admin cannot run %s', async (_name, sql) => {
    expect(await run(user(ids.admin), sql)).toEqual(failed(INSUFFICIENT_PRIVILEGE));
  });

  it.each(FUNCTIONS)('service_role can run %s and gets the device error', async (_name, sql) => {
    expect(await run(service, sql)).toEqual(failed(INVALID_AUTHORIZATION));
  });

  it.each([anon, user(ids.admin), service])(
    'nobody can run recipes_device directly',
    async (actor) => {
      expect(await run(actor, `select public.recipes_device('${'0'.repeat(64)}') as v`)).toEqual(
        failed(INSUFFICIENT_PRIVILEGE),
      );
    },
  );
});

// ---------------------------------------------------------------------
// The device check
// ---------------------------------------------------------------------

describe('which devices may add recipes', () => {
  it.each([
    ['an admin', 'admin'],
    ['an editor', 'editor'],
  ] as const)('a recipes device issued by %s may', async (_name, token) => {
    expect(await begin(token)).toEqual({ status: 'ok', value: { existing: null } });
  });

  it.each([
    ['a sync device, issued by an admin', 'shop', ROLE_REFUSED],
    ['someone who is no longer a member', 'former', ROLE_REFUSED],
    ['nobody (issuer deleted)', 'orphan', ROLE_REFUSED],
    ['a deleted device', 'revoked', INVALID_AUTHORIZATION],
    ['an unknown token', 'unknown', INVALID_AUTHORIZATION],
  ] as const)('%s is refused', async (_name, token, code) => {
    expect(await begin(token)).toEqual(failed(code));
    expect(await save(token)).toEqual(failed(code));
    expect(await recordFailure(token)).toEqual(failed(code));
    expect(await scalar<number>('select count(*)::int as v from public.recipes')).toBe(0);
    expect(await scalar<number>('select count(*)::int as v from public.attention_items')).toBe(0);
  });

  it('refuses a device once its issuer is removed, and allows it once they are back', async () => {
    expect((await begin('editor')).status).toBe('ok');
    await db.query(`delete from public.members where user_id = $1`, [ids.editor]);
    expect(await begin('editor')).toEqual(failed(ROLE_REFUSED));
    await db.query(`insert into public.members (user_id, role) values ($1, 'editor')`, [
      ids.editor,
    ]);
    expect((await begin('editor')).status).toBe('ok');
  });

  it('keeps a sync device refused when its issuer is an admin', async () => {
    expect(await begin('shop')).toEqual(failed(ROLE_REFUSED));
    expect(await run(service, 'select public.recipes_catalog($1) as v', [hashes.shop])).toEqual(
      failed(ROLE_REFUSED),
    );
  });

  it.each(['admin', 'editor'] as const)(
    'refuses a recipes device from %s on grocery sync, like an unknown token',
    async (token) => {
      expect(
        await run(service, 'select public.grocery_sync_pull_v2($1) as v', [hashes[token]]),
      ).toEqual(failed(INVALID_AUTHORIZATION));
      expect(
        await run(service, `select public.grocery_sync_push_v2($1, 'Groceries', null, '[]') as v`, [
          hashes[token],
        ]),
      ).toEqual(failed(INVALID_AUTHORIZATION));
    },
  );

  it('no longer has capture as a device purpose', async () => {
    await expect(
      db.query(
        `insert into public.grocery_devices (name, token_hash, purpose)
         values ('Old name', '${'e'.repeat(64)}', 'capture')`,
      ),
    ).rejects.toThrow(/invalid input value for enum device_purpose/);
    expect(
      await scalar<string>(
        `select string_agg(e::text, ',' order by e::text) as v from unnest(enum_range(null::public.device_purpose)) as e`,
      ),
    ).toBe('recipes,sync');
  });

  it('has dropped the capture_ functions and renamed the rate-limit table', async () => {
    expect(
      await scalar<number>(
        `select count(*)::int as v from pg_proc
         where pronamespace = 'public'::regnamespace and proname like 'capture\\_%'`,
      ),
    ).toBe(0);
    expect(
      await scalar<boolean>(`select to_regclass('public.capture_rate_limits') is null as v`),
    ).toBe(true);
  });

  it('keeps recipes_device closed to public, anon, and the API roles', async () => {
    expect(
      await scalar<boolean>(
        `select not (
           has_function_privilege('anon', 'public.recipes_device(text)', 'execute')
           or has_function_privilege('authenticated', 'public.recipes_device(text)', 'execute')
           or has_function_privilege('service_role', 'public.recipes_device(text)', 'execute')
         ) as v`,
      ),
    ).toBe(true);
  });

  it('records when the device was last used', async () => {
    await begin('admin');
    expect(
      await scalar<boolean>(
        'select last_used_at is not null as v from public.grocery_devices where id = $1',
        [ids.adminDevice],
      ),
    ).toBe(true);
  });
});

// ---------------------------------------------------------------------
// Rate limit
// ---------------------------------------------------------------------

describe('rate limit', () => {
  it('allows 30 requests an hour per device, then refuses', async () => {
    for (let i = 0; i < 30; i += 1) expect((await begin('admin')).status).toBe('ok');
    expect(await begin('admin')).toEqual(failed(RATE_LIMITED));
    expect(await begin('admin')).toEqual(failed(RATE_LIMITED));
    // The count stops at the limit, and other devices are not affected.
    expect(
      await scalar<number>(
        'select request_count as v from public.recipes_rate_limits where device_id = $1',
        [ids.adminDevice],
      ),
    ).toBe(30);
    expect((await begin('editor')).status).toBe('ok');
  });

  it('starts a new window after an hour', async () => {
    for (let i = 0; i < 30; i += 1) await begin('admin');
    await db.query(
      `update public.recipes_rate_limits set window_start = now() - interval '61 minutes'`,
    );
    expect((await begin('admin')).status).toBe('ok');
    expect(
      await scalar<number>(
        'select request_count as v from public.recipes_rate_limits where device_id = $1',
        [ids.adminDevice],
      ),
    ).toBe(1);
  });
});

// ---------------------------------------------------------------------
// Begin, catalog, save
// ---------------------------------------------------------------------

describe('recipes_begin', () => {
  it('returns a saved recipe that has one of the links', async () => {
    const saved = await save('admin');
    expect(saved.status).toBe('ok');
    const found = await begin('admin', ['https://other.example/', URL_A]);
    expect(found).toEqual({
      status: 'ok',
      value: {
        existing: {
          id: saved.status === 'ok' ? saved.value.id : '',
          title: 'Lentil soup',
          edited: false,
        },
      },
    });
  });

  it('refuses more than 8 links', async () => {
    const urls = Array.from({ length: 9 }, (_, i) => `https://a.example/${i}`);
    expect(await begin('admin', urls)).toEqual(failed(INVALID_PARAMETER));
  });
});

describe('recipes_catalog', () => {
  it('returns the ingredients with their aliases', async () => {
    expect(await run(service, 'select public.recipes_catalog($1) as v', [hashes.editor])).toEqual({
      status: 'ok',
      value: [{ id: ids.onion, name: 'onion', aliases: ['onions'] }],
    });
  });
});

describe('recipes_save_recipe', () => {
  it('saves a recipe as To try, not reviewed, with its lines', async () => {
    const saved = await save('editor');
    expect(saved).toMatchObject({ status: 'ok', value: { title: 'Lentil soup', already: false } });
    const { rows } = await db.query<Record<string, unknown>>(
      `select title, source_url, servings, active_minutes, steps, status, reviewed_at, tags,
              exclude_from_fixtures,
              (select count(*)::int from public.recipe_ingredients ri where ri.recipe_id = r.id) as lines
       from public.recipes r`,
    );
    expect(rows).toEqual([
      {
        title: 'Lentil soup',
        source_url: URL_A,
        servings: 4,
        active_minutes: 30,
        steps: ['Soften the onion.', 'Simmer.'],
        status: 'to_try',
        reviewed_at: null,
        tags: [],
        exclude_from_fixtures: false,
        lines: 1,
      },
    ]);
  });

  it('ignores keys it does not read, such as id, status, and reviewed', async () => {
    const other = await scalar<string>(
      `insert into public.recipes (title, status) values ('Keep me', 'keep') returning id as v`,
    );
    const saved = await save('admin', {
      ...RECIPE,
      id: other,
      status: 'keep',
      reviewed: true,
      rating: 5,
      tags: ['x'],
    });
    expect(saved.status).toBe('ok');
    expect(saved.status === 'ok' && saved.value.id).not.toBe(other);
    expect(
      await scalar<string>(`select title as v from public.recipes where id = $1`, [other]),
    ).toBe('Keep me');
    const { rows } = await db.query<Record<string, unknown>>(
      `select status, reviewed_at, tags from public.recipes where source_url = $1`,
      [URL_A],
    );
    expect(rows).toEqual([{ status: 'to_try', reviewed_at: null, tags: [] }]);
  });

  it('keeps an existing recipe with the same link', async () => {
    const first = await save('admin');
    const second = await save('admin', { ...RECIPE, title: 'Another' });
    expect(second).toEqual({
      status: 'ok',
      value: {
        id: first.status === 'ok' ? first.value.id : '',
        title: 'Lentil soup',
        already: true,
      },
    });
    expect(await scalar<number>('select count(*)::int as v from public.recipes')).toBe(1);
  });

  it('adds a recipe_incomplete item for a preview-only page', async () => {
    const saved = await save('admin', RECIPE, ROWS, true);
    const { rows } = await db.query<Record<string, unknown>>(
      `select kind, recipe_id, detail from public.attention_items`,
    );
    expect(rows).toEqual([
      {
        kind: 'recipe_incomplete',
        recipe_id: saved.status === 'ok' ? saved.value.id : '',
        detail: { reason: 'preview-only', url: URL_A },
      },
    ]);
  });

  it.each([
    ['a blank title', { ...RECIPE, title: ' ' }, ROWS],
    ['no title', { ...RECIPE, title: null }, ROWS],
    ['a long title', { ...RECIPE, title: 'a'.repeat(201) }, ROWS],
    ['a long source name', { ...RECIPE, source_name: 'a'.repeat(201) }, ROWS],
    ['a source that is not a web link', { ...RECIPE, source_url: 'javascript:alert(1)' }, ROWS],
    ['zero servings', { ...RECIPE, servings: 0 }, ROWS],
    ['too many minutes', { ...RECIPE, active_minutes: 10_081 }, ROWS],
    ['long steps', { ...RECIPE, steps: ['a'.repeat(20_001)] }, ROWS],
    ['too many steps', { ...RECIPE, steps: Array.from({ length: 1001 }, () => 'Stir.') }, ROWS],
    ['too many lines', RECIPE, Array.from({ length: 301 }, () => ROWS[0])],
  ])('refuses %s', async (_name, recipe, rows) => {
    expect(await save('admin', recipe, rows)).toEqual(failed(INVALID_PARAMETER));
    expect(await scalar<number>('select count(*)::int as v from public.recipes')).toBe(0);
  });
});

// ---------------------------------------------------------------------
// To fix
// ---------------------------------------------------------------------

describe('recipes_record_failure', () => {
  it('adds an open import_failed item with the link and text', async () => {
    expect(await recordFailure('editor')).toEqual({ status: 'ok', value: { recorded: true } });
    const { rows } = await db.query<Record<string, unknown>>(
      `select kind, summary, detail, recipe_id, created_by, resolved_at from public.attention_items`,
    );
    expect(rows).toEqual([
      {
        kind: 'import_failed',
        summary: 'A shared link had no recipe we could read.',
        detail: { url: URL_A, reason: 'no-recipe', source: 'share', text: 'some text' },
        recipe_id: null,
        created_by: null,
        resolved_at: null,
      },
    ]);
  });

  it('leaves out blank text', async () => {
    await recordFailure('admin', URL_A, 'no-recipe', '  ');
    expect(await scalar<unknown>('select detail as v from public.attention_items')).toEqual({
      url: URL_A,
      reason: 'no-recipe',
      source: 'share',
    });
  });

  it('adds no second open item for the same link', async () => {
    await recordFailure('admin');
    expect(await recordFailure('admin')).toEqual({ status: 'ok', value: { recorded: false } });
    expect(await scalar<number>('select count(*)::int as v from public.attention_items')).toBe(1);
  });

  it.each([
    ['a link that is not a web link', 'file:///etc/passwd', 'no-recipe', null],
    ['a reason with other characters', URL_A, 'No Recipe!', null],
    ['text over the limit', URL_A, 'no-recipe', 'a'.repeat(10_001)],
  ])('refuses %s', async (_name, url, reason, text) => {
    expect(await recordFailure('admin', url, reason, text)).toEqual(failed(INVALID_PARAMETER));
  });
});
