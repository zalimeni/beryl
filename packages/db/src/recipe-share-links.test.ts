import { createHash } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

const ids = {
  admin: '00000000-0000-4000-8000-0000000000b1',
  editor: '00000000-0000-4000-8000-0000000000b2',
  outsider: '00000000-0000-4000-8000-0000000000b3',
  recipe: '10000000-0000-4000-8000-0000000000b1',
  other: '10000000-0000-4000-8000-0000000000b2',
};
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const TOKEN = 'A'.repeat(43);
const TOKEN2 = 'B'.repeat(43);

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of [ids.admin, ids.editor, ids.outsider]) await createAuthUser(db, id);
}, 60_000);

beforeEach(async () => {
  await db.exec(
    'truncate public.members, public.recipes, public.recipe_share_links, public.share_lookup_limits cascade',
  );
  await db.query(
    `insert into public.members (user_id, role) values ($1, 'admin'), ($2, 'editor')`,
    [ids.admin, ids.editor],
  );
  await db.query(
    `insert into public.recipes (id, title, source_name, source_url, servings, steps, notes, tags, status)
     values ($1, 'Shared pie', 'Gran', 'https://example.test/pie', 4, array['Bake it'], 'Family note', array['pie'], 'keep'),
            ($2, 'Private stew', null, null, 2, array['Stew it'], null, '{}', 'to_try')`,
    [ids.recipe, ids.other],
  );
  await db.query(
    `insert into public.recipe_ingredients (recipe_id, position, section, original_text)
     values ($1, 1, null, '2 eggs'), ($1, 0, 'crust', '200 g flour')`,
    [ids.recipe],
  );
});

afterAll(async () => {
  await db.close();
});

async function code(actor: Actor, sql: string, params: unknown[] = []): Promise<string | null> {
  try {
    await queryAs(db, actor, sql, params);
    return null;
  } catch (error) {
    return String((error as { code?: unknown }).code);
  }
}

const share = (actor: Actor, token: string, recipe = ids.recipe) =>
  queryAs(db, actor, 'select public.create_recipe_share_link($1, $2)', [recipe, sha(token)]);

async function lookup(token: string | null, ip: string | null = '203.0.113.9') {
  const { rows } = await queryAs<{ r: Record<string, unknown> | null }>(
    db,
    anon,
    'select public.shared_recipe($1, $2) as r',
    [token === null ? null : sha(token), ip],
  );
  return rows[0]!.r;
}

describe('who may share', () => {
  it.each([
    ['admin', user(ids.admin), null],
    ['editor', user(ids.editor), null],
    ['outsider', user(ids.outsider), '42501'],
    ['anon', anon, '42501'],
    ['service', service, '42501'],
  ] as const)('%s', async (_name, actor, expected) => {
    const sql = 'select public.create_recipe_share_link($1, $2)';
    expect(await code(actor, sql, [ids.recipe, sha(TOKEN)])).toBe(expected);
    const stop = 'select public.revoke_recipe_share_link($1)';
    expect(await code(actor, stop, [ids.recipe])).toBe(expected);
  });

  it('rejects an unknown recipe and a malformed hash', async () => {
    const sql = 'select public.create_recipe_share_link($1, $2)';
    expect(await code(user(ids.admin), sql, [ids.recipe.replace('b1', 'ff'), sha(TOKEN)])).toBe(
      'P0002',
    );
    expect(await code(user(ids.admin), sql, [ids.recipe, TOKEN])).toBe('22023');
  });
});

describe('storage', () => {
  it('stores only the hash, and no API role reads it', async () => {
    await share(user(ids.admin), TOKEN);
    const { rows } = await db.query<Record<string, string>>(
      'select * from public.recipe_share_links',
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.token_hash).toBe(sha(TOKEN));
    expect(JSON.stringify(rows)).not.toContain(TOKEN);
    const sel = 'select token_hash from public.recipe_share_links';
    expect(await code(user(ids.admin), sel)).toBe('42501');
    expect(await code(anon, sel)).toBe('42501');
    expect(await code(service, 'select 1 from public.recipe_share_links')).toBe('42501');
    expect(await code(user(ids.admin), 'select created_by from public.recipe_share_links')).toBe(
      '42501',
    );
  });

  it('lets admin and editor read link status, and no direct writes', async () => {
    await share(user(ids.admin), TOKEN);
    const read = 'select id, recipe_id, created_at, revoked_at from public.recipe_share_links';
    expect((await queryAs(db, user(ids.editor), read)).rows).toHaveLength(1);
    expect((await queryAs(db, user(ids.outsider), read)).rows).toHaveLength(0);
    expect(await code(anon, read)).toBe('42501');
    const write = `insert into public.recipe_share_links (recipe_id, token_hash) values ('${ids.other}', '${sha('x')}')`;
    expect(await code(user(ids.admin), write)).toBe('42501');
    expect(await code(user(ids.admin), 'delete from public.recipe_share_links')).toBe('42501');
    expect(
      await code(user(ids.admin), 'update public.recipe_share_links set revoked_at = null'),
    ).toBe('42501');
  });

  it('keeps the limit table closed', async () => {
    for (const actor of [anon, user(ids.admin), service]) {
      expect(await code(actor, 'select * from public.share_lookup_limits')).toBe('42501');
    }
  });

  it('allows one active link per recipe', async () => {
    await share(user(ids.admin), TOKEN);
    await expect(
      db.query(`insert into public.recipe_share_links (recipe_id, token_hash) values ($1, $2)`, [
        ids.recipe,
        sha('other'),
      ]),
    ).rejects.toMatchObject({ code: '23505' });
  });
});

describe('make, replace, stop', () => {
  it('opens the link, replaces it, and stops it at once', async () => {
    expect(await lookup(TOKEN)).toBeNull();
    await share(user(ids.admin), TOKEN);
    expect(await lookup(TOKEN)).toMatchObject({ title: 'Shared pie' });

    await share(user(ids.editor), TOKEN2);
    expect(await lookup(TOKEN)).toBeNull();
    expect(await lookup(TOKEN2)).toMatchObject({ title: 'Shared pie' });

    const stop = await queryAs<{ r: boolean }>(
      db,
      user(ids.editor),
      'select public.revoke_recipe_share_link($1) as r',
      [ids.recipe],
    );
    expect(stop.rows[0]!.r).toBe(true);
    expect(await lookup(TOKEN2)).toBeNull();
    const again = await queryAs<{ r: boolean }>(
      db,
      user(ids.editor),
      'select public.revoke_recipe_share_link($1) as r',
      [ids.recipe],
    );
    expect(again.rows[0]!.r).toBe(false);
  });

  it('shows a live recipe', async () => {
    await share(user(ids.admin), TOKEN);
    await db.query(`update public.recipes set title = 'Better pie' where id = $1`, [ids.recipe]);
    expect(await lookup(TOKEN)).toMatchObject({ title: 'Better pie' });
  });

  it('does not share another recipe, and removing a recipe removes its link', async () => {
    await share(user(ids.admin), TOKEN);
    expect(JSON.stringify(await lookup(TOKEN))).not.toContain('Private stew');
    await db.query('delete from public.recipes where id = $1', [ids.recipe]);
    expect(await lookup(TOKEN)).toBeNull();
  });
});

describe('what the public sees', () => {
  it('returns only the allowed fields, with ingredients in order', async () => {
    await share(user(ids.admin), TOKEN);
    expect(await lookup(TOKEN)).toEqual({
      title: 'Shared pie',
      source_name: 'Gran',
      source_url: 'https://example.test/pie',
      servings: 4,
      active_minutes: null,
      unattended_minutes: null,
      tags: ['pie'],
      steps: ['Bake it'],
      notes: 'Family note',
      ingredients: [
        { section: 'crust', text: '200 g flour' },
        { section: null, text: '2 eggs' },
      ],
    });
  });

  it('does not return a source link that is not a web address', async () => {
    await db.query(`update public.recipes set source_url = 'javascript:alert(1)' where id = $1`, [
      ids.recipe,
    ]);
    await share(user(ids.admin), TOKEN);
    expect(await lookup(TOKEN)).toMatchObject({ source_url: null });
  });
});

describe('no oracle', () => {
  it('gives the same result for unknown, revoked, malformed, empty, and null tokens', async () => {
    await share(user(ids.admin), TOKEN);
    await queryAs(db, user(ids.admin), 'select public.revoke_recipe_share_link($1)', [ids.recipe]);
    const tokens = [
      TOKEN,
      'C'.repeat(43),
      'short',
      '',
      '%00\u0000x'.slice(0, 2),
      'é'.repeat(500),
      null,
    ];
    const results = [];
    for (const t of tokens) results.push(await lookup(t, `198.51.100.${results.length}`));
    expect(results.every((r) => r === null)).toBe(true);
  });

  it('is refused for anon and not callable by the signed-in role', async () => {
    const sql = "select public.shared_recipe('x', null)";
    expect(await code(anon, sql)).toBeNull();
    expect(await code(user(ids.admin), sql)).toBe('42501');
    expect(await code(service, sql)).toBe('42501');
  });
});

describe('rate limit', () => {
  const rawLookup = async (hash: string | null, ip: string | null) =>
    (
      await queryAs<{ r: unknown }>(db, anon, 'select public.shared_recipe($1, $2) as r', [
        hash,
        ip,
      ])
    ).rows[0]!.r;

  it('refuses a client after 20 failures, valid token included', async () => {
    await share(user(ids.admin), TOKEN);
    for (let i = 0; i < 20; i += 1) expect(await lookup(`nope${i}`, '192.0.2.1')).toBeNull();
    expect(await lookup(TOKEN, '192.0.2.1')).toBeNull();
    // Another client is not affected.
    expect(await lookup(TOKEN, '192.0.2.2')).toMatchObject({ title: 'Shared pie' });
    // A refused lookup writes nothing more.
    const { rows } = await db.query<{ failures: number }>(
      `select failures from public.share_lookup_limits where bucket = 'all'`,
    );
    expect(rows[0]!.failures).toBe(20);
  });

  it('never refuses on the total: a valid token opens, and nothing more is written', async () => {
    await share(user(ids.admin), TOKEN);
    await db.query(
      `insert into public.share_lookup_limits (bucket, window_start, failures)
       values ('all', now(), 10000)`,
    );
    expect(await lookup(TOKEN, '192.0.2.3')).toMatchObject({ title: 'Shared pie' });
    expect(await lookup('nope', '192.0.2.3')).toBeNull();
    const { rows } = await db.query<{ bucket: string; failures: number }>(
      'select bucket, failures from public.share_lookup_limits',
    );
    expect(rows).toEqual([{ bucket: 'all', failures: 10000 }]);
  });

  it('starts a new window after an hour', async () => {
    await share(user(ids.admin), TOKEN);
    await db.query(
      `insert into public.share_lookup_limits (bucket, window_start, failures)
       values ('all', now() - interval '61 minutes', 10000)`,
    );
    expect(await lookup('nope')).toBeNull();
    const { rows } = await db.query<{ failures: number }>(
      `select failures from public.share_lookup_limits where bucket = 'all'`,
    );
    expect(rows[0]!.failures).toBe(1);
  });

  it('stores no client address', async () => {
    await lookup('nope', '192.0.2.77');
    const { rows } = await db.query('select bucket from public.share_lookup_limits');
    expect(JSON.stringify(rows)).not.toContain('192.0.2.77');
  });

  it.each([
    ['one IPv6 /64 is one client', '2001:db8:1:2::1', '2001:db8:1:2:ffff::9', 1],
    ['different /64s are two', '2001:db8:1:2::1', '2001:db8:1:3::1', 2],
    ['IPv4 is by /32', '192.0.2.1', '192.0.2.2', 2],
    ['bad text shares the unknown bucket', 'not an ip', "'; drop", 1],
    ['null is the unknown bucket too', null, 'x', 1],
  ])('%s', async (_name, first, second, buckets) => {
    await lookup('nope', first);
    await lookup('nope', second);
    const { rows } = await db.query<{ n: number }>(
      `select count(*)::int as n from public.share_lookup_limits where bucket <> 'all'`,
    );
    expect(rows[0]!.n).toBe(buckets);
  });

  it('treats a malformed hash as an ordinary counted miss, with no error', async () => {
    for (const bad of ['short', 'A'.repeat(64), TOKEN, '']) {
      expect(await rawLookup(bad, '192.0.2.50')).toBeNull();
    }
    const { rows } = await db.query<{ failures: number }>(
      `select failures from public.share_lookup_limits where bucket = 'all'`,
    );
    expect(rows[0]!.failures).toBe(4);
  });
});
