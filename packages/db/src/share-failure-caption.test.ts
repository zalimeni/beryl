// One open To fix item per shared Instagram post, with its caption (#523,
// migration 20261230162800_share_failure_caption.sql).

import { hashDeviceToken } from '@beryl/core';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

const INSUFFICIENT_PRIVILEGE = '42501';
const ADMIN = '00000000-0000-4000-8000-00000000000a';
// A made-up token with the right shape. Not a real token.
const TOKEN = `bgs_${'A'.repeat(43)}`;
const URL_A = 'https://recipes.example/soup';

let db: PGlite;
let hash: string;

beforeAll(async () => {
  db = await createMigratedDb();
  await createAuthUser(db, ADMIN);
  hash = await hashDeviceToken(TOKEN);
  await db.query(`insert into public.members (user_id, role) values ($1, 'admin')`, [ADMIN]);
  await db.query(
    `insert into public.grocery_devices (name, token_hash, created_by, purpose)
     values ('Admin phone', $1, $2, 'recipes')`,
    [hash, ADMIN],
  );
}, 60_000);

beforeEach(async () => {
  await db.exec(
    'truncate public.attention_items, public.recipes_rate_limits, public.recipes cascade',
  );
});

afterAll(async () => {
  await db.close();
});

type Outcome = { status: 'ok'; value: unknown } | { status: 'error'; code: string };

async function run(actor: Actor, sql: string, params: unknown[]): Promise<Outcome> {
  try {
    const result = await queryAs<{ v: unknown }>(db, actor, sql, params);
    return { status: 'ok', value: result.rows[0]?.v };
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error) {
      return { status: 'error', code: String((error as { code: unknown }).code) };
    }
    throw error;
  }
}

describe('recipes_record_failure for an Instagram post', () => {
  const POST = 'https://www.instagram.com/p/AbCdE12345/';
  const REEL = 'https://www.instagram.com/reel/AbCdE12345/';
  const CALL = `select public.recipes_record_failure($1, $2, $3, $4, $5, $6) as v`;

  const share = (url: string, reason: string, caption: string | null, text: string | null = null) =>
    run(service, CALL, [hash, url, reason, `Summary for ${reason}`, text, caption]);

  const items = async () => {
    const { rows } = await db.query<{ summary: string; detail: Record<string, unknown> }>(
      'select summary, detail from public.attention_items order by created_at',
    );
    return rows;
  };

  const seed = (detail: Record<string, unknown>) =>
    db.query(
      `insert into public.attention_items (kind, summary, detail)
       values ('import_failed', 'Old summary', $1)`,
      [JSON.stringify(detail)],
    );

  it.each([
    ['a query', `${POST}?img_index=3&igsh=abc`, POST],
    ['no www and no slash', 'http://instagram.com/p/AbCdE12345#x', POST],
    ['a user name', 'https://m.instagram.com/cook.example/reel/AbCdE12345/', REEL],
    ['the reels form', 'https://www.instagram.com/reels/AbCdE12345/', REEL],
    ['the tv form', 'https://www.instagram.com/tv/AbCdE12345/', POST],
  ])('stores one address for a link with %s', async (_name, url, stored) => {
    await share(url, 'no-recipe', 'A day out.');
    expect((await items()).map((item) => item.detail.url)).toEqual([stored]);
  });

  it('keeps one item for the same post shared in other forms', async () => {
    expect(await share(`${POST}?img_index=3`, 'recipe-by-message', 'Comment.')).toEqual({
      status: 'ok',
      value: { recorded: true },
    });
    for (const url of [POST, REEL]) {
      expect(await share(url, 'no-recipe', 'Other words.', 'copied')).toEqual({
        status: 'ok',
        value: { recorded: false },
      });
    }
    expect(await items()).toEqual([
      {
        summary: 'Summary for recipe-by-message',
        detail: {
          url: POST,
          reason: 'recipe-by-message',
          source: 'share',
          caption: 'Comment.',
          text: 'copied',
        },
      },
    ]);
  });

  it('keeps separate items for separate posts and other links', async () => {
    await share(POST, 'no-recipe', null);
    await share('https://www.instagram.com/p/ZzZzZ99999/', 'no-recipe', null);
    await share(`${URL_A}?page=1`, 'no-recipe', null);
    await share(`${URL_A}?page=2`, 'no-recipe', null);
    expect(await items()).toHaveLength(4);
  });

  it('gives a web import item for the post the caption and the reason', async () => {
    await seed({ url: `${POST}?img_index=3`, reason: 'no-recipe' });
    expect(await share(POST, 'recipe-by-message', 'Comment.')).toEqual({
      status: 'ok',
      value: { recorded: false },
    });
    expect(await items()).toEqual([
      {
        summary: 'Summary for recipe-by-message',
        detail: { url: POST, reason: 'recipe-by-message', caption: 'Comment.' },
      },
    ]);
  });

  it.each([
    ['no-recipe', 'recipe-in-images', 'recipe-in-images'],
    ['recipe-in-images', 'no-recipe', 'recipe-in-images'],
    ['recipe-in-images', 'recipe-by-message', 'recipe-by-message'],
    ['recipe-by-message', 'recipe-in-images', 'recipe-by-message'],
    ['several-links', 'recipe-not-parsed', 'several-links'],
  ])('with a caption kept, %s then %s gives %s', async (first, second, kept) => {
    await share(POST, first, 'First.');
    await share(POST, second, 'Second.');
    expect(await items()).toEqual([
      {
        summary: `Summary for ${kept}`,
        detail: { url: POST, reason: kept, source: 'share', caption: 'First.' },
      },
    ]);
  });

  const only = async () => (await items())[0]?.detail;

  it('keeps an offer by message that has no caption', async () => {
    await share(POST, 'recipe-by-message', null);
    await share(POST, 'no-recipe', 'Later.');
    expect(await only()).toMatchObject({ reason: 'recipe-by-message', caption: 'Later.' });
  });

  it('raises a sign-in wall to an offer by message from the copied text', async () => {
    await share(POST, 'login-wall', null);
    await share(POST, 'recipe-by-message', null, 'Comment for it.');
    expect(await items()).toEqual([
      {
        summary: 'Summary for recipe-by-message',
        detail: {
          url: POST,
          reason: 'recipe-by-message',
          source: 'share',
          text: 'Comment for it.',
        },
      },
    ]);
  });

  it('does not take a raised web item back', async () => {
    await seed({ url: POST, reason: 'no-recipe' });
    await share(POST, 'recipe-by-message', null);
    await share(POST, 'no-recipe', 'Later.');
    expect(await only()).toEqual({ url: POST, reason: 'recipe-by-message', caption: 'Later.' });
  });

  it('cleans and cuts the caption', async () => {
    await share(POST, 'no-recipe', ` a\u0007b\u200bc\u202ed\u{e0041}\r\ne\tf ${'x'.repeat(6000)}`);
    const [item] = await items();
    const caption = item?.detail.caption as string;
    expect(caption.startsWith('abcd\ne\tf xx')).toBe(true);
    expect(caption).toHaveLength(5000);
  });

  it('leaves out a caption with nothing to read', async () => {
    await share(POST, 'no-recipe', ' \u200b \n ');
    expect((await items())[0]?.detail).not.toHaveProperty('caption');
  });

  it('takes the five arguments of the function deployed before this change', async () => {
    const old = `select public.recipes_record_failure(
      device_token_hash => $1, url => $2, reason => 'no-recipe',
      summary => 'Old', shared_text => null) as v`;
    expect(await run(service, old, [hash, `${POST}?img_index=1`])).toEqual({
      status: 'ok',
      value: { recorded: true },
    });
    expect((await items())[0]?.detail.url).toBe(POST);
  });

  it.each([
    ['anon', anon],
    ['a member', user(ADMIN)],
  ])('refuses %s', async (_name, actor) => {
    const args = [hash, POST, 'no-recipe', 'Summary', null, 'Caption'];
    expect(await run(actor, CALL, args)).toEqual({ status: 'error', code: INSUFFICIENT_PRIVILEGE });
    expect(await items()).toEqual([]);
  });
});

describe('recipes_begin for an Instagram post', () => {
  const VARIANTS = [
    'https://www.instagram.com/p/AbCdE12345/',
    'https://www.instagram.com/reel/AbCdE12345/',
  ];
  const BEGIN = 'select public.recipes_begin($1, $2) as v';

  const found = async (saved: string, urls: string[] = VARIANTS) => {
    await db.query(`insert into public.recipes (title, source_url) values ('Soup', $1)`, [saved]);
    const outcome = await run(service, BEGIN, [hash, urls]);
    return outcome.status === 'ok' && (outcome.value as { existing: unknown }).existing !== null;
  };

  it.each([
    ['https://www.instagram.com/p/AbCdE12345/?img_index=3', true],
    ['https://www.instagram.com/tv/AbCdE12345', true],
    ['https://www.instagram.com/p/AbCdE12345xyz/', false],
    ['https://evil.example/p/AbCdE12345/', false],
  ])('a recipe saved as %s is found: %s', async (saved, expected) => {
    expect(await found(saved)).toBe(expected);
  });

  it('still matches other links exactly', async () => {
    expect(await found(`${URL_A}?page=2`, [URL_A])).toBe(false);
  });

  it.each([
    ['anon', anon],
    ['a member', user(ADMIN)],
  ])('refuses %s', async (_name, actor) => {
    expect(await run(actor, BEGIN, [hash, VARIANTS])).toEqual({
      status: 'error',
      code: INSUFFICIENT_PRIVILEGE,
    });
  });
});

describe('recipes_save_recipe for an Instagram post', () => {
  const POST = 'https://www.instagram.com/p/AbCdE12345/';
  const REEL = 'https://www.instagram.com/reel/AbCdE12345/';

  const save = async (saved: string, shared: string) => {
    await db.query(`insert into public.recipes (title, source_url) values ('Soup', $1)`, [saved]);
    const outcome = await run(
      service,
      'select public.recipes_save_recipe($1, $2::jsonb, $3::jsonb) as v',
      [hash, JSON.stringify({ title: 'Shared soup', source_url: shared, steps: [] }), '[]'],
    );
    const { rows } = await db.query('select id from public.recipes');
    return { outcome, count: rows.length };
  };

  it.each([
    [POST, REEL],
    [REEL, POST],
    [`${POST}?img_index=3`, POST],
    ['https://www.instagram.com/tv/AbCdE12345', REEL],
  ])('keeps the recipe saved as %s when %s is shared', async (saved, shared) => {
    expect(await save(saved, shared)).toMatchObject({
      outcome: { status: 'ok', value: { title: 'Soup', already: true } },
      count: 1,
    });
  });

  it.each([
    ['https://www.instagram.com/p/ZzZzZ99999/', POST],
    [`${URL_A}?page=2`, URL_A],
  ])('saves beside %s when %s is shared', async (saved, shared) => {
    expect(await save(saved, shared)).toMatchObject({
      outcome: { status: 'ok', value: { already: false } },
      count: 2,
    });
  });

  it.each([
    ['anon', anon],
    ['a member', user(ADMIN)],
  ])('refuses %s', async (_name, actor) => {
    const args = [hash, JSON.stringify({ title: 'Soup' }), '[]'];
    const sql = 'select public.recipes_save_recipe($1, $2::jsonb, $3::jsonb) as v';
    expect(await run(actor, sql, args)).toEqual({ status: 'error', code: INSUFFICIENT_PRIVILEGE });
  });
});
