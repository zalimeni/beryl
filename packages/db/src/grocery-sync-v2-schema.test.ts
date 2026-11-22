import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

// Tests for 20261122170000_grocery_sync_v2_tables.sql (issue #295).

const INSUFFICIENT_PRIVILEGE = '42501';
const CHECK_VIOLATION = '23514';
const UNIQUE_VIOLATION = '23505';

// Fixed ids keep the fixtures readable. They are random, not real users.
const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  outsider: '00000000-0000-4000-8000-000000000000',
  device: '70000000-0000-4000-8000-000000000001',
  recipe: '90000000-0000-4000-8000-000000000001',
  ingredient: 'a0000000-0000-4000-8000-000000000001',
  pending: '80000000-0000-4000-8000-000000000001',
  claimed: '80000000-0000-4000-8000-000000000002',
};

const actors = {
  admin: user(ids.admin),
  editor: user(ids.editor),
  outsider: user(ids.outsider),
  anon,
  service,
} satisfies Record<string, Actor>;
type ActorName = keyof typeof actors;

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
  await db.query(`insert into public.recipes (id, title) values ($1, 'Fixture recipe')`, [
    ids.recipe,
  ]);
  await db.query(`insert into public.canonical_ingredients (id, name) values ($1, 'lentils')`, [
    ids.ingredient,
  ]);
  await db.query(`insert into public.grocery_queue (id, title) values ($1, 'Rice')`, [ids.pending]);
  await db.query(
    `insert into public.grocery_queue (id, title, status, claimed_device_id, claimed_at)
     values ($1, 'Beans', 'claimed', $2, now())`,
    [ids.claimed, ids.device],
  );
  await db.query(`insert into public.grocery_queue_recipes (queue_id, recipe_id) values ($1, $2)`, [
    ids.pending,
    ids.recipe,
  ]);
});

async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows;
}

async function errorCode(run: Promise<unknown>): Promise<string> {
  try {
    await run;
  } catch (error) {
    return String((error as { code?: unknown }).code);
  }
  return 'none';
}

async function attempt(actor: Actor, sql: string, params: unknown[] = []): Promise<string> {
  return errorCode(queryAs(db, actor, sql, params));
}

describe('grocery_line_status', () => {
  it('has the five states, in order', async () => {
    expect(
      await rows(
        `select e.enumlabel::text as label from pg_enum e
         where e.enumtypid = 'public.grocery_line_status'::regtype order by e.enumsortorder`,
      ),
    ).toEqual(['pending', 'claimed', 'on_list', 'bought', 'removed'].map((label) => ({ label })));
  });
});

describe('grocery_queue defaults', () => {
  it('starts a line as pending with no extras', async () => {
    expect(
      await rows(
        `select status::text, status_at is not null as has_status_at, amounts::text,
                canonical_ingredient_id, item_norm, buy_as, amount_text, url_path,
                claimed_device_id, claimed_at, list_name, last_seen_at, last_seen_title,
                reminder_id
         from public.grocery_queue where id = $1`,
        [ids.pending],
      ),
    ).toEqual([
      {
        status: 'pending',
        has_status_at: true,
        amounts: '[]',
        canonical_ingredient_id: null,
        item_norm: null,
        buy_as: null,
        amount_text: null,
        url_path: null,
        claimed_device_id: null,
        claimed_at: null,
        list_name: null,
        last_seen_at: null,
        last_seen_title: null,
        reminder_id: null,
      },
    ]);
  });
});

describe('grocery_queue checks', () => {
  it.each([
    ['no device and no time', `'claimed', null, null`, CHECK_VIOLATION],
    ['a time but no device', `'claimed', null, now()`, 'none'],
    ['a device but no time', `'claimed', '${ids.device}', null`, CHECK_VIOLATION],
    ['a device and a time', `'claimed', '${ids.device}', now()`, 'none'],
    ['pending with no device', `'pending', null, null`, 'none'],
    ['on_list with no device', `'on_list', null, null`, 'none'],
  ])('a claimed line: %s', async (_name, values, expected) => {
    expect(
      await errorCode(
        db.query(
          `insert into public.grocery_queue (title, status, claimed_device_id, claimed_at)
           values ('Oats', ${values})`,
        ),
      ),
    ).toBe(expected);
  });

  it.each([
    ['amount_text', 200, CHECK_VIOLATION, 'text'],
    ['url_path', 300, CHECK_VIOLATION, 'text'],
    ['list_name', 100, CHECK_VIOLATION, 'text'],
    ['last_seen_title', 200, CHECK_VIOLATION, 'text'],
    ['reminder_id', 200, CHECK_VIOLATION, 'text'],
  ])('%s allows %i characters and refuses one more', async (column, max, code) => {
    const set = (n: number) =>
      db.query(`update public.grocery_queue set ${column} = repeat('x', $1) where id = $2`, [
        n,
        ids.pending,
      ]);
    expect(await errorCode(set(max))).toBe('none');
    expect(await errorCode(set(max + 1))).toBe(code);
  });

  it.each([
    ['an array', `'[{"quantity": 2, "unit": "g"}]'`, 'none'],
    ['an empty array', `'[]'`, 'none'],
    ['an object', `'{}'`, CHECK_VIOLATION],
    ['a string', `'"x"'`, CHECK_VIOLATION],
    ['null', `'null'`, CHECK_VIOLATION],
  ])('amounts: %s', async (_name, literal, expected) => {
    expect(
      await errorCode(
        db.query(`update public.grocery_queue set amounts = ${literal}::jsonb where id = $1`, [
          ids.pending,
        ]),
      ),
    ).toBe(expected);
  });

  it('stores a buy_as kind and refuses an unknown one', async () => {
    expect(
      await errorCode(
        db.query(`update public.grocery_queue set buy_as = 'measured' where id = $1`, [
          ids.pending,
        ]),
      ),
    ).toBe('none');
    expect(
      await errorCode(
        db.query(`update public.grocery_queue set buy_as = 'lots' where id = $1`, [ids.pending]),
      ),
    ).toBe('22P02');
  });
});

describe('grocery_queue foreign keys', () => {
  it('clears the ingredient when the catalog row goes', async () => {
    await db.query(`update public.grocery_queue set canonical_ingredient_id = $1 where id = $2`, [
      ids.ingredient,
      ids.pending,
    ]);
    await db.query(`delete from public.canonical_ingredients where id = $1`, [ids.ingredient]);
    expect(
      await rows(`select canonical_ingredient_id from public.grocery_queue where id = $1`, [
        ids.pending,
      ]),
    ).toEqual([{ canonical_ingredient_id: null }]);
  });

  it('keeps a claimed line, with no device, when its device is deleted', async () => {
    await db.query(`delete from public.grocery_devices where id = $1`, [ids.device]);
    expect(
      await rows(
        `select status::text as status, claimed_device_id, claimed_at is not null as has_time
         from public.grocery_queue where id = $1`,
        [ids.claimed],
      ),
    ).toEqual([{ status: 'claimed', claimed_device_id: null, has_time: true }]);
  });
});

describe('grocery_queue_recipes', () => {
  it('refuses the same link twice', async () => {
    expect(
      await errorCode(
        db.query(`insert into public.grocery_queue_recipes (queue_id, recipe_id) values ($1, $2)`, [
          ids.pending,
          ids.recipe,
        ]),
      ),
    ).toBe(UNIQUE_VIOLATION);
  });

  it('drops a link when the line goes, or when the recipe goes', async () => {
    await db.query(
      `insert into public.grocery_queue_recipes (queue_id, recipe_id) values ($1, $2)`,
      [ids.claimed, ids.recipe],
    );
    await db.query(`delete from public.grocery_queue where id = $1`, [ids.claimed]);
    expect(await rows(`select count(*)::int as n from public.grocery_queue_recipes`)).toEqual([
      { n: 1 },
    ]);
    await db.query(`delete from public.recipes where id = $1`, [ids.recipe]);
    expect(await rows(`select count(*)::int as n from public.grocery_queue_recipes`)).toEqual([
      { n: 0 },
    ]);
  });

  it.each<[ActorName, number]>([
    ['admin', 1],
    ['editor', 1],
    ['outsider', 0],
  ])('%s reads %i link(s)', async (name, expected) => {
    const result = await queryAs(db, actors[name], 'select * from public.grocery_queue_recipes');
    expect(result.rows).toHaveLength(expected);
  });

  it.each<ActorName>(['admin', 'editor', 'outsider', 'anon', 'service'])(
    '%s cannot insert, update, or delete a link',
    async (name) => {
      for (const sql of [
        `insert into public.grocery_queue_recipes (queue_id, recipe_id)
         values ('${ids.claimed}', '${ids.recipe}')`,
        `update public.grocery_queue_recipes set recipe_id = recipe_id`,
        `delete from public.grocery_queue_recipes`,
      ]) {
        expect(await attempt(actors[name], sql), sql).toBe(INSUFFICIENT_PRIVILEGE);
      }
    },
  );

  it.each(['anon', 'service_role'])(
    'gives %s no privilege on the table or its columns',
    async (role) => {
      expect(
        await rows(
          `select has_table_privilege($1, 'public.grocery_queue_recipes',
                  'select, insert, update, delete, truncate, references, trigger')
             or has_any_column_privilege($1, 'public.grocery_queue_recipes',
                  'select, insert, update, references') as v`,
          [role],
        ),
      ).toEqual([{ v: false }]);
    },
  );

  it('has row level security on', async () => {
    expect(
      await rows(
        `select relrowsecurity as v from pg_class where oid = 'public.grocery_queue_recipes'::regclass`,
      ),
    ).toEqual([{ v: true }]);
  });
});

describe('grocery_queue access', () => {
  it.each<ActorName>(['admin', 'editor', 'outsider', 'anon', 'service'])(
    '%s cannot insert a line',
    async (name) => {
      expect(
        await attempt(actors[name], `insert into public.grocery_queue (title) values ('Lentils')`),
      ).toBe(INSUFFICIENT_PRIVILEGE);
    },
  );

  it('gives authenticated no insert privilege on the table or any column', async () => {
    expect(
      await rows(
        `select has_table_privilege('authenticated', 'public.grocery_queue', 'INSERT')
                 or has_any_column_privilege('authenticated', 'public.grocery_queue', 'INSERT')
                 as v`,
      ),
    ).toEqual([{ v: false }]);
    expect(
      await rows(
        `select has_any_column_privilege('authenticated', 'public.grocery_queue', 'INSERT') as v`,
      ),
    ).toEqual([{ v: false }]);
  });

  it('has no insert policy left', async () => {
    expect(
      await rows(
        `select polname::text as name from pg_policy
         where polrelid = 'public.grocery_queue'::regclass and polcmd = 'a'`,
      ),
    ).toEqual([]);
  });

  it.each<ActorName>(['admin', 'editor', 'outsider', 'anon', 'service'])(
    '%s cannot update a line',
    async (name) => {
      for (const column of ['status', 'list_name', 'amount_text', 'reminder_id']) {
        expect(
          await attempt(actors[name], `update public.grocery_queue set ${column} = ${column}`),
          column,
        ).toBe(INSUFFICIENT_PRIVILEGE);
      }
    },
  );

  it.each<[ActorName, number]>([
    ['admin', 2],
    ['editor', 2],
    ['outsider', 0],
  ])('%s reads %i lines, with the new columns', async (name, expected) => {
    const result = await queryAs(
      db,
      actors[name],
      `select status, status_at, canonical_ingredient_id, item_norm, buy_as, amount_text, amounts,
              url_path, claimed_device_id, claimed_at, list_name, last_seen_at, last_seen_title,
              reminder_id
       from public.grocery_queue`,
    );
    expect(result.rows).toHaveLength(expected);
  });

  it.each<ActorName>(['admin', 'editor'])('lets %s delete a pending line only', async (name) => {
    const result = await queryAs(db, actors[name], 'delete from public.grocery_queue');
    expect(result.affectedRows).toBe(1);
    expect(await rows(`select id, status::text from public.grocery_queue`)).toEqual([
      { id: ids.claimed, status: 'claimed' },
    ]);
  });

  it.each(['on_list', 'bought', 'removed'])(
    'does not let a member delete a %s line',
    async (status) => {
      await db.query(`update public.grocery_queue set status = $1 where id = $2`, [
        status,
        ids.pending,
      ]);
      const result = await queryAs(
        db,
        actors.admin,
        `delete from public.grocery_queue where id = $1`,
        [ids.pending],
      );
      expect(result.affectedRows).toBe(0);
    },
  );

  it('does not let anon or service_role delete', async () => {
    for (const name of ['anon', 'service'] as const) {
      expect(await attempt(actors[name], 'delete from public.grocery_queue')).toBe(
        INSUFFICIENT_PRIVILEGE,
      );
    }
  });
});

describe('grocery_devices list names', () => {
  it.each(['list_name', 'reported_list_name'])('refuses a blank or long %s', async (column) => {
    for (const value of [`''`, `'   '`, `repeat('x', 101)`]) {
      expect(
        await errorCode(
          db.query(`update public.grocery_devices set ${column} = ${value} where id = $1`, [
            ids.device,
          ]),
        ),
        value,
      ).toBe(CHECK_VIOLATION);
    }
    expect(
      await errorCode(
        db.query(`update public.grocery_devices set ${column} = repeat('x', 100) where id = $1`, [
          ids.device,
        ]),
      ),
    ).toBe('none');
  });

  it('starts with no names', async () => {
    expect(
      await rows(
        `select list_name, reported_list_name, reported_list_name_at
         from public.grocery_devices where id = $1`,
        [ids.device],
      ),
    ).toEqual([{ list_name: null, reported_list_name: null, reported_list_name_at: null }]);
  });

  it('lets an admin update list_name', async () => {
    const result = await queryAs(
      db,
      actors.admin,
      `update public.grocery_devices set list_name = 'Groceries' where id = $1`,
      [ids.device],
    );
    expect(result.affectedRows).toBe(1);
    expect(
      await rows(`select list_name from public.grocery_devices where id = $1`, [ids.device]),
    ).toEqual([{ list_name: 'Groceries' }]);
  });

  it.each(['reported_list_name', 'reported_list_name_at'])(
    'does not let an admin update %s',
    async (column) => {
      const value = column.endsWith('_at') ? 'now()' : `'Groceries'`;
      expect(
        await attempt(actors.admin, `update public.grocery_devices set ${column} = ${value}`),
      ).toBe(INSUFFICIENT_PRIVILEGE);
    },
  );

  it('lets an admin read the three new columns', async () => {
    const result = await queryAs(
      db,
      actors.admin,
      `select list_name, reported_list_name, reported_list_name_at from public.grocery_devices`,
    );
    expect(result.rows).toHaveLength(1);
  });

  it('lets an editor update list_name on a device the editor added', async () => {
    await db.query(`update public.grocery_devices set created_by = $1 where id = $2`, [
      ids.editor,
      ids.device,
    ]);
    const result = await queryAs(
      db,
      actors.editor,
      `update public.grocery_devices set list_name = 'Groceries' where id = $1`,
      [ids.device],
    );
    expect(result.affectedRows).toBe(1);
  });

  it('does not let a person with no members row update list_name', async () => {
    const result = await queryAs(
      db,
      actors.outsider,
      `update public.grocery_devices set list_name = 'Groceries'`,
    );
    expect(result.affectedRows).toBe(0);
  });

  it('does not let an editor update a device another member added', async () => {
    const result = await queryAs(
      db,
      actors.editor,
      `update public.grocery_devices set list_name = 'Groceries'`,
    );
    expect(result.affectedRows).toBe(0);
  });

  it.each(['anon', 'service'] as const)(
    '%s cannot read or update the new columns',
    async (name) => {
      expect(
        await attempt(
          actors[name],
          'select list_name, reported_list_name from public.grocery_devices',
        ),
      ).toBe(INSUFFICIENT_PRIVILEGE);
      expect(await attempt(actors[name], `update public.grocery_devices set list_name = 'x'`)).toBe(
        INSUFFICIENT_PRIVILEGE,
      );
    },
  );
});

describe('grocery_purchases', () => {
  const purchase = (key: string, queueId: string | null) =>
    db.query(
      `insert into public.grocery_purchases
         (item_key, title, completed_at, completed_at_source, queue_id, canonical_ingredient_id)
       values ($1, 'Rice', now(), 'observed', $2, $3)`,
      [key, queueId, ids.ingredient],
    );

  it('allows one purchase per line', async () => {
    await purchase(`q:${ids.pending}`, ids.pending);
    expect(await errorCode(purchase(`q:${ids.pending}:again`, ids.pending))).toBe(UNIQUE_VIOLATION);
    expect(await errorCode(purchase(`q:${ids.claimed}`, ids.claimed))).toBe('none');
  });

  it('allows any number of purchases with no line', async () => {
    await purchase('t:milk', null);
    expect(await errorCode(purchase('t:eggs', null))).toBe('none');
  });

  it('keeps the purchase when the line goes, and when the catalog row goes', async () => {
    await purchase(`q:${ids.pending}`, ids.pending);
    await db.query(`delete from public.grocery_queue where id = $1`, [ids.pending]);
    await db.query(`delete from public.canonical_ingredients where id = $1`, [ids.ingredient]);
    expect(
      await rows(`select queue_id, canonical_ingredient_id from public.grocery_purchases`),
    ).toEqual([{ queue_id: null, canonical_ingredient_id: null }]);
  });

  it('shows the new columns to members and nobody else', async () => {
    await purchase(`q:${ids.pending}`, ids.pending);
    const sql = 'select queue_id, canonical_ingredient_id from public.grocery_purchases';
    expect((await queryAs(db, actors.admin, sql)).rows).toHaveLength(1);
    expect((await queryAs(db, actors.outsider, sql)).rows).toHaveLength(0);
    expect(await attempt(actors.anon, sql)).toBe(INSUFFICIENT_PRIVILEGE);
    expect(await attempt(actors.service, sql)).toBe(INSUFFICIENT_PRIVILEGE);
  });
});

describe('indexes', () => {
  it.each([
    [
      'grocery_queue_waiting_idx',
      `CREATE INDEX grocery_queue_waiting_idx ON public.grocery_queue USING btree (status, created_at) WHERE (status = ANY (ARRAY['pending'::grocery_line_status, 'claimed'::grocery_line_status]))`,
    ],
    [
      'grocery_queue_open_ingredient_idx',
      `CREATE INDEX grocery_queue_open_ingredient_idx ON public.grocery_queue USING btree (canonical_ingredient_id) WHERE (status = ANY (ARRAY['pending'::grocery_line_status, 'claimed'::grocery_line_status, 'on_list'::grocery_line_status]))`,
    ],
    [
      'grocery_queue_recipes_recipe_id_idx',
      `CREATE INDEX grocery_queue_recipes_recipe_id_idx ON public.grocery_queue_recipes USING btree (recipe_id)`,
    ],
    [
      'grocery_purchases_queue_id_key',
      `CREATE UNIQUE INDEX grocery_purchases_queue_id_key ON public.grocery_purchases USING btree (queue_id) WHERE (queue_id IS NOT NULL)`,
    ],
  ])('%s is defined exactly as intended', async (name, definition) => {
    expect(
      await rows(`select indexdef from pg_indexes where schemaname = 'public' and indexname = $1`, [
        name,
      ]),
    ).toEqual([{ indexdef: definition }]);
  });
});

describe('comments', () => {
  it('describe every new column, table, and type', async () => {
    expect(
      await rows(
        `select c.relname || '.' || a.attname as name
         from pg_attribute a join pg_class c on c.oid = a.attrelid
         where c.relnamespace = 'public'::regnamespace and a.attnum > 0 and not a.attisdropped
           and (c.relname, a.attname) in (
             ('grocery_queue', 'status'), ('grocery_queue', 'status_at'),
             ('grocery_queue', 'canonical_ingredient_id'), ('grocery_queue', 'item_norm'),
             ('grocery_queue', 'buy_as'), ('grocery_queue', 'amount_text'),
             ('grocery_queue', 'amounts'), ('grocery_queue', 'url_path'),
             ('grocery_queue', 'claimed_device_id'), ('grocery_queue', 'claimed_at'),
             ('grocery_queue', 'list_name'), ('grocery_queue', 'last_seen_at'),
             ('grocery_queue', 'last_seen_title'), ('grocery_queue', 'reminder_id'),
             ('grocery_queue_recipes', 'queue_id'), ('grocery_queue_recipes', 'recipe_id'),
             ('grocery_devices', 'list_name'), ('grocery_devices', 'reported_list_name'),
             ('grocery_devices', 'reported_list_name_at'),
             ('grocery_purchases', 'queue_id'), ('grocery_purchases', 'canonical_ingredient_id'))
           and col_description(c.oid, a.attnum) is null`,
      ),
    ).toEqual([]);
    expect(
      await rows(
        `select obj_description('public.grocery_queue_recipes'::regclass, 'pg_class') is not null as t,
                obj_description('public.grocery_line_status'::regtype, 'pg_type') is not null as e`,
      ),
    ).toEqual([{ t: true, e: true }]);
  });
});
