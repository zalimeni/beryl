import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

const INSUFFICIENT_PRIVILEGE = '42501';
const CHECK_VIOLATION = '23514';
const NOT_NULL_VIOLATION = '23502';
const UNIQUE_VIOLATION = '23505';

// Fixed ids keep the fixtures readable. They are random, not real users.
const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  groceries: '00000000-0000-4000-8000-000000000009',
  outsider: '00000000-0000-4000-8000-000000000000',
  canonical: '20000000-0000-4000-8000-000000000001',
  preference: '30000000-0000-4000-8000-000000000001',
  note: '40000000-0000-4000-8000-000000000001',
};

const actors = {
  admin: user(ids.admin),
  editor: user(ids.editor),
  groceries: user(ids.groceries),
  outsider: user(ids.outsider),
  anon,
} satisfies Record<string, Actor>;

type ActorName = keyof typeof actors;

type Outcome =
  | { readonly status: 'ok'; readonly rows: number }
  | {
      readonly status: 'error';
      readonly code: string;
      readonly message: string;
      readonly constraint?: string;
    };

function isDbError(
  error: unknown,
): error is { code: string; message: string; constraint?: string } {
  return typeof error === 'object' && error !== null && 'code' in error;
}

/** Run a statement as an actor and capture success or failure. */
async function attempt(
  actor: Actor,
  sql: string,
  params: unknown[] = [],
  measure: 'affected' | 'count' = 'affected',
): Promise<Outcome> {
  try {
    const result = await queryAs<{ n: number }>(db, actor, sql, params);
    const rows = measure === 'count' ? result.rows[0]!.n : (result.affectedRows ?? 0);
    return { status: 'ok', rows };
  } catch (error) {
    if (isDbError(error)) {
      return {
        status: 'error',
        code: error.code,
        message: error.message,
        constraint: error.constraint,
      };
    }
    throw error;
  }
}

/** Run a statement as the table owner, which skips RLS, and capture the outcome. */
async function attemptAsOwner(sql: string, params: unknown[] = []): Promise<Outcome> {
  try {
    const result = await db.query(sql, params);
    return { status: 'ok', rows: result.affectedRows ?? 0 };
  } catch (error) {
    if (isDbError(error)) {
      return {
        status: 'error',
        code: error.code,
        message: error.message,
        constraint: error.constraint,
      };
    }
    throw error;
  }
}

const ok = (rows: number) => ({ status: 'ok', rows });
const denied = { status: 'error', code: INSUFFICIENT_PRIVILEGE };
const violates = (code: string, constraint?: string) => ({
  status: 'error',
  code,
  ...(constraint ? { constraint } : {}),
});

let db: PGlite;
let initialSettings: Record<string, unknown>;

// Booting PGlite and applying migrations takes a couple of seconds, so build
// one database per file and reset the rows between tests.
beforeAll(async () => {
  db = await createMigratedDb();
  // Read the row exactly as the migration left it, before any test changes it.
  initialSettings = (
    await db.query<Record<string, unknown>>('select * from public.household_settings')
  ).rows[0]!;
  for (const id of Object.values(ids).slice(0, 4)) await createAuthUser(db, id);
}, 60_000);

// Runs as the owner (postgres), which bypasses RLS.
beforeEach(async () => {
  await db.exec(`
    truncate public.members, public.canonical_ingredients,
      public.preferences, public.preference_notes cascade;
    update public.household_settings set
      adults = null, children = null, min_servings = null,
      active_minutes_limit = null, cooking_days = '{}', planning_day = null,
      option_count = 4, recency_window_days = 21;
  `);
  await db.query(
    `insert into public.members (user_id, role) values
       ($1, 'admin'), ($2, 'editor'), ($3, 'groceries')`,
    [ids.admin, ids.editor, ids.groceries],
  );
  await db.query(`insert into public.canonical_ingredients (id, name) values ($1, 'fixture')`, [
    ids.canonical,
  ]);
  await db.query(
    `insert into public.preferences (id, rule_text, canonical_ingredient_id, rule_type)
     values ($1, 'fixture rule', $2, 'reduce')`,
    [ids.preference, ids.canonical],
  );
  await db.query(
    `insert into public.preference_notes (id, note_text, expires_on)
     values ($1, 'fixture note', current_date + 1)`,
    [ids.note],
  );
});

afterAll(async () => {
  await db.close();
});

// ---------------------------------------------------------------------
// household_settings
// ---------------------------------------------------------------------

describe('household_settings defaults', () => {
  it('ships one row with neutral defaults and no household values', () => {
    expect(initialSettings).toMatchObject({
      id: true,
      adults: null,
      children: null,
      min_servings: null,
      active_minutes_limit: null,
      cooking_days: [],
      planning_day: null,
      option_count: 4,
      recency_window_days: 21,
    });
  });

  it('holds exactly one row', async () => {
    const { rows } = await db.query<{ n: number }>(
      'select count(*)::int as n from public.household_settings',
    );
    expect(rows[0]!.n).toBe(1);
  });
});

describe('household_settings single row', () => {
  it.each([
    ['a second default insert', 'insert into public.household_settings default values'],
    ['a second insert with id true', 'insert into public.household_settings (id) values (true)'],
  ])('rejects %s, even for the owner', async (_name, sql) => {
    expect(await attemptAsOwner(sql)).toMatchObject(
      violates(UNIQUE_VIOLATION, 'household_settings_pkey'),
    );
  });

  it('rejects a row with id false, even for the owner', async () => {
    expect(
      await attemptAsOwner('insert into public.household_settings (id) values (false)'),
    ).toMatchObject(violates(CHECK_VIOLATION, 'household_settings_single_row'));
  });

  it('rejects moving the row to id false, even for the owner', async () => {
    expect(await attemptAsOwner('update public.household_settings set id = false')).toMatchObject(
      violates(CHECK_VIOLATION, 'household_settings_single_row'),
    );
  });
});

describe('household_settings policies', () => {
  const settingsAccess: Record<ActorName, 'rows' | 'none' | 'denied'> = {
    admin: 'rows',
    editor: 'rows',
    groceries: 'none',
    outsider: 'none',
    anon: 'denied',
  };

  it.each(Object.entries(settingsAccess) as [ActorName, 'rows' | 'none' | 'denied'][])(
    '%s has %s access',
    async (name, access) => {
      const actor = actors[name];
      const select = await attempt(
        actor,
        'select count(*)::int as n from public.household_settings',
        [],
        'count',
      );
      const update = await attempt(actor, 'update public.household_settings set adults = 2');
      // Nobody gets insert or delete. With no table privilege the error is
      // "permission denied", whatever the role.
      const insert = await attempt(
        actor,
        'insert into public.household_settings (id) values (true)',
      );
      const remove = await attempt(actor, 'delete from public.household_settings');

      if (access === 'rows') {
        expect(select).toEqual(ok(1));
        expect(update).toEqual(ok(1));
      } else if (access === 'none') {
        expect(select).toEqual(ok(0));
        expect(update).toEqual(ok(0));
      } else {
        expect(select).toMatchObject(denied);
        expect(update).toMatchObject(denied);
      }
      expect(insert).toMatchObject(denied);
      expect(remove).toMatchObject(denied);
    },
  );

  it('lets admin and editor save every setting', async () => {
    for (const name of ['admin', 'editor'] as const) {
      const result = await attempt(
        actors[name],
        `update public.household_settings set
           adults = 2, children = 1, min_servings = 4, active_minutes_limit = 45,
           cooking_days = '{1,3,5}', planning_day = 7, option_count = 5,
           recency_window_days = 14`,
      );
      expect(result).toEqual(ok(1));
    }
    const { rows } = await db.query(
      'select adults, children, cooking_days, planning_day from public.household_settings',
    );
    expect(rows).toEqual([{ adults: 2, children: 1, cooking_days: [1, 3, 5], planning_day: 7 }]);
  });

  it('leaves the row untouched after blocked writes', async () => {
    for (const name of ['groceries', 'outsider', 'anon'] as const) {
      await attempt(actors[name], 'update public.household_settings set adults = 9');
      await attempt(actors[name], 'delete from public.household_settings');
    }
    const { rows } = await db.query('select adults from public.household_settings');
    expect(rows).toEqual([{ adults: null }]);
  });

  it.each(['id', 'created_at', 'updated_at'])(
    'does not let signed-in users write %s',
    async (column) => {
      const value = column === 'id' ? 'true' : 'now()';
      expect(
        await attempt(actors.admin, `update public.household_settings set ${column} = ${value}`),
      ).toMatchObject(denied);
    },
  );

  it('stamps updated_at on update', async () => {
    // Backdate the row with the trigger off, so the update must move it.
    await db.exec(`
      alter table public.household_settings disable trigger household_settings_set_updated_at;
      update public.household_settings set updated_at = now() - interval '1 day';
      alter table public.household_settings enable trigger household_settings_set_updated_at;
    `);
    expect(await attempt(actors.editor, 'update public.household_settings set adults = 1')).toEqual(
      ok(1),
    );
    const { rows } = await db.query<{ fresh: boolean }>(
      `select updated_at > now() - interval '1 minute' as fresh from public.household_settings`,
    );
    expect(rows).toEqual([{ fresh: true }]);
  });

  describe('service_role', () => {
    it('can read and update but not insert or delete', async () => {
      expect(
        await attempt(
          service,
          'select count(*)::int as n from public.household_settings',
          [],
          'count',
        ),
      ).toEqual(ok(1));
      expect(await attempt(service, 'update public.household_settings set adults = 2')).toEqual(
        ok(1),
      );
      expect(
        await attempt(service, 'insert into public.household_settings (id) values (true)'),
      ).toMatchObject(denied);
      expect(await attempt(service, 'delete from public.household_settings')).toMatchObject(denied);
    });
  });
});

describe('household_settings checks', () => {
  const accepted: [string, string][] = [
    ['adults', '0'],
    ['adults', '2'],
    ['adults', 'null'],
    ['children', '0'],
    ['children', 'null'],
    ['min_servings', '1'],
    ['min_servings', 'null'],
    ['active_minutes_limit', '1'],
    ['active_minutes_limit', 'null'],
    ['cooking_days', `'{}'`],
    ['cooking_days', `'{1}'`],
    ['cooking_days', `'{7,1,4}'`],
    ['cooking_days', `'{1,2,3,4,5,6,7}'`],
    ['planning_day', '1'],
    ['planning_day', '7'],
    ['planning_day', 'null'],
    ['option_count', '3'],
    ['option_count', '5'],
    ['recency_window_days', '1'],
  ];

  it.each(accepted)('accepts %s = %s', async (column, value) => {
    expect(
      await attemptAsOwner(`update public.household_settings set ${column} = ${value}`),
    ).toEqual(ok(1));
  });

  const rejected: [string, string, string, string][] = [
    ['adults', '-1', CHECK_VIOLATION, 'household_settings_adults_nonnegative'],
    ['children', '-1', CHECK_VIOLATION, 'household_settings_children_nonnegative'],
    ['min_servings', '0', CHECK_VIOLATION, 'household_settings_min_servings_positive'],
    ['min_servings', '-3', CHECK_VIOLATION, 'household_settings_min_servings_positive'],
    [
      'active_minutes_limit',
      '0',
      CHECK_VIOLATION,
      'household_settings_active_minutes_limit_positive',
    ],
    ['cooking_days', `'{0}'`, CHECK_VIOLATION, 'household_settings_cooking_days_valid'],
    ['cooking_days', `'{8}'`, CHECK_VIOLATION, 'household_settings_cooking_days_valid'],
    ['cooking_days', `'{1,1}'`, CHECK_VIOLATION, 'household_settings_cooking_days_valid'],
    ['cooking_days', `'{1,3,1}'`, CHECK_VIOLATION, 'household_settings_cooking_days_valid'],
    ['cooking_days', `'{1,null}'`, CHECK_VIOLATION, 'household_settings_cooking_days_valid'],
    ['cooking_days', 'null', NOT_NULL_VIOLATION, 'cooking_days'],
    ['planning_day', '0', CHECK_VIOLATION, 'household_settings_planning_day_range'],
    ['planning_day', '8', CHECK_VIOLATION, 'household_settings_planning_day_range'],
    ['option_count', '2', CHECK_VIOLATION, 'household_settings_option_count_range'],
    ['option_count', '6', CHECK_VIOLATION, 'household_settings_option_count_range'],
    ['option_count', 'null', NOT_NULL_VIOLATION, 'option_count'],
    [
      'recency_window_days',
      '0',
      CHECK_VIOLATION,
      'household_settings_recency_window_days_positive',
    ],
    ['recency_window_days', 'null', NOT_NULL_VIOLATION, 'recency_window_days'],
  ];

  it.each(rejected)('rejects %s = %s', async (column, value, code) => {
    const result = await attemptAsOwner(
      `update public.household_settings set ${column} = ${value}`,
    );
    expect(result).toMatchObject({ status: 'error', code });
    if (result.status === 'error' && code === CHECK_VIOLATION) {
      const expected = rejected.find(([c, v]) => c === column && v === value)![3];
      expect(result.constraint).toBe(expected);
    }
  });
});

describe('is_weekday_set()', () => {
  it.each([
    ['{}', true],
    ['{1}', true],
    ['{5,2,7}', true],
    ['{1,2,3,4,5,6,7}', true],
    ['{0}', false],
    ['{8}', false],
    ['{-1}', false],
    ['{3,3}', false],
    ['{1,null}', false],
  ])('returns the right answer for %s', async (literal, expected) => {
    const { rows } = await db.query<{ ok: boolean }>(
      'select public.is_weekday_set($1::smallint[]) as ok',
      [literal],
    );
    expect(rows[0]!.ok).toBe(expected);
  });

  it('returns false for null', async () => {
    const { rows } = await db.query<{ ok: boolean }>(
      'select public.is_weekday_set(null::smallint[]) as ok',
    );
    expect(rows[0]!.ok).toBe(false);
  });
});

// ---------------------------------------------------------------------
// preferences and preference_notes
// ---------------------------------------------------------------------

const listTables = {
  preferences: {
    insert: `insert into public.preferences (rule_text) values ('new rule')`,
    update: `update public.preferences set rule_text = rule_text || ' changed'`,
  },
  preference_notes: {
    insert: `insert into public.preference_notes (note_text, expires_on)
             values ('new note', current_date + 7)`,
    update: `update public.preference_notes set note_text = note_text || ' changed'`,
  },
} as const;

type ListTable = keyof typeof listTables;
const listTableNames = Object.keys(listTables) as ListTable[];

type Expectation = 'full' | 'blocked' | 'denied';

// full: every operation works. blocked: reads see nothing, writes change
// nothing or fail RLS. denied: no table privilege at all.
const listAccess: Record<ActorName, Expectation> = {
  admin: 'full',
  editor: 'full',
  groceries: 'blocked',
  outsider: 'blocked',
  anon: 'denied',
};

const listCases = listTableNames.flatMap((table) =>
  (Object.keys(listAccess) as ActorName[]).map((name) => ({
    table,
    name,
    access: listAccess[name],
  })),
);

describe('preferences and notes policies', () => {
  it.each(listCases)('$table: $name has $access access', async ({ table, name, access }) => {
    const actor = actors[name];
    const spec = listTables[table];

    const select = await attempt(
      actor,
      `select count(*)::int as n from public.${table}`,
      [],
      'count',
    );
    const insert = await attempt(actor, spec.insert);
    const update = await attempt(actor, spec.update);
    const remove = await attempt(actor, `delete from public.${table}`);

    if (access === 'full') {
      expect(select).toEqual(ok(1));
      expect(insert).toEqual(ok(1));
      expect(update).toEqual(ok(2));
      expect(remove).toEqual(ok(2));
    } else if (access === 'blocked') {
      expect(select).toEqual(ok(0));
      expect(insert).toMatchObject(denied);
      expect(update).toEqual(ok(0));
      expect(remove).toEqual(ok(0));
    } else {
      expect(select).toMatchObject(denied);
      expect(insert).toMatchObject(denied);
      expect(update).toMatchObject(denied);
      expect(remove).toMatchObject(denied);
    }
  });

  it('leaves rows untouched after blocked writes', async () => {
    for (const name of ['groceries', 'outsider', 'anon'] as const) {
      for (const table of listTableNames) {
        await attempt(actors[name], listTables[table].update);
        await attempt(actors[name], `delete from public.${table}`);
      }
    }
    const { rows } = await db.query<{ texts: string[] }>(
      `select array[(select rule_text from public.preferences),
                    (select note_text from public.preference_notes)] as texts`,
    );
    expect(rows[0]!.texts).toEqual(['fixture rule', 'fixture note']);
  });

  it.each(listTableNames)('gives service_role full row access to %s', async (table) => {
    const spec = listTables[table];
    expect(
      await attempt(service, `select count(*)::int as n from public.${table}`, [], 'count'),
    ).toEqual(ok(1));
    expect(await attempt(service, spec.insert)).toEqual(ok(1));
    expect(await attempt(service, spec.update)).toEqual(ok(2));
    expect(await attempt(service, `delete from public.${table}`)).toEqual(ok(2));
  });

  it('takes effect at once when a role changes', async () => {
    const select = 'select count(*)::int as n from public.preferences';
    expect(await attempt(actors.groceries, select, [], 'count')).toEqual(ok(0));
    await db.query(`update public.members set role = 'editor' where user_id = $1`, [ids.groceries]);
    expect(await attempt(actors.groceries, select, [], 'count')).toEqual(ok(1));
  });

  it.each(['household_settings', 'preferences', 'preference_notes'])(
    'denies truncate on %s to every API role',
    async (table) => {
      for (const actor of [...Object.values(actors), service]) {
        expect(await attempt(actor, `truncate public.${table} cascade`)).toMatchObject(denied);
      }
    },
  );

  it.each(listTableNames)('stamps updated_at on %s', async (table) => {
    const trigger = `${table}_set_updated_at`;
    await db.exec(`
      alter table public.${table} disable trigger ${trigger};
      update public.${table} set updated_at = now() - interval '1 day';
      alter table public.${table} enable trigger ${trigger};
    `);
    expect(await attempt(actors.admin, listTables[table].update)).toEqual(ok(1));
    const { rows } = await db.query<{ fresh: boolean }>(
      `select updated_at > now() - interval '1 minute' as fresh from public.${table}`,
    );
    expect(rows).toEqual([{ fresh: true }]);
  });
});

describe('created_by', () => {
  it.each([
    ['admin', ids.admin],
    ['editor', ids.editor],
  ] as const)('defaults to the caller (%s)', async (name, id) => {
    for (const table of listTableNames) {
      expect(await attempt(actors[name], listTables[table].insert)).toEqual(ok(1));
    }
    for (const table of listTableNames) {
      const { rows } = await db.query<{ created_by: string | null }>(
        `select created_by from public.${table} where created_by is not null`,
      );
      expect(rows).toEqual([{ created_by: id }]);
      await db.query(`delete from public.${table}`);
    }
  });

  it.each(listTableNames)('is null for rows with no caller (%s)', async (table) => {
    const { rows } = await db.query<{ created_by: string | null }>(
      `select created_by from public.${table}`,
    );
    expect(rows).toEqual([{ created_by: null }]);
  });

  it.each([
    [
      'preferences insert',
      `insert into public.preferences (rule_text, created_by) values ('x', '${ids.editor}')`,
    ],
    [
      'notes insert',
      `insert into public.preference_notes (note_text, expires_on, created_by)
       values ('x', current_date, '${ids.editor}')`,
    ],
    ['preferences update', `update public.preferences set created_by = '${ids.editor}'`],
    ['notes update', `update public.preference_notes set created_by = '${ids.editor}'`],
  ])('cannot be set by a signed-in user (%s)', async (_name, sql) => {
    expect(await attempt(actors.admin, sql)).toMatchObject(denied);
  });
});

describe('on delete set null', () => {
  it('keeps a preference but drops its ingredient and rule type when the ingredient is deleted', async () => {
    expect(await attemptAsOwner('delete from public.canonical_ingredients')).toEqual(ok(1));
    const { rows } = await db.query(
      'select rule_text, canonical_ingredient_id, rule_type from public.preferences',
    );
    expect(rows).toEqual([
      { rule_text: 'fixture rule', canonical_ingredient_id: null, rule_type: null },
    ]);
  });

  it('lets a signed-in editor delete an ingredient that a preference uses', async () => {
    expect(
      await attempt(actors.editor, 'delete from public.canonical_ingredients where id = $1', [
        ids.canonical,
      ]),
    ).toEqual(ok(1));
    const { rows } = await db.query('select canonical_ingredient_id from public.preferences');
    expect(rows).toEqual([{ canonical_ingredient_id: null }]);
  });

  it.each(listTableNames)(
    'keeps %s rows and clears created_by when the user is deleted',
    async (table) => {
      const author = await createAuthUser(db);
      await db.query(`update public.${table} set created_by = $1`, [author]);
      await db.query('delete from auth.users where id = $1', [author]);
      const { rows } = await db.query(`select created_by from public.${table}`);
      expect(rows).toEqual([{ created_by: null }]);
    },
  );
});

describe('preferences checks', () => {
  it.each([
    ['no ingredient and no rule type', 'null', 'null'],
    ['an ingredient and no rule type', `'${ids.canonical}'`, 'null'],
    ['an ingredient and reduce', `'${ids.canonical}'`, `'reduce'`],
    ['an ingredient and avoid_as_main', `'${ids.canonical}'`, `'avoid_as_main'`],
  ])('accepts %s', async (_name, ingredient, ruleType) => {
    expect(
      await attemptAsOwner(
        `insert into public.preferences (rule_text, canonical_ingredient_id, rule_type)
         values ('x', ${ingredient}, ${ruleType})`,
      ),
    ).toEqual(ok(1));
  });

  it.each(['reduce', 'avoid_as_main'])(
    'rejects rule type %s without an ingredient',
    async (ruleType) => {
      expect(
        await attemptAsOwner(
          `insert into public.preferences (rule_text, rule_type) values ('x', '${ruleType}')`,
        ),
      ).toMatchObject(violates(CHECK_VIOLATION, 'preferences_rule_type_needs_ingredient'));
    },
  );

  it('rejects an unknown rule type', async () => {
    expect(
      await attemptAsOwner(
        `insert into public.preferences (rule_text, canonical_ingredient_id, rule_type)
         values ('x', '${ids.canonical}', 'nope')`,
      ),
    ).toMatchObject({ status: 'error', code: '22P02' });
  });

  it('rejects adding a rule type to a preference with no ingredient', async () => {
    await db.query('update public.preferences set canonical_ingredient_id = null');
    expect(
      await attemptAsOwner(`update public.preferences set rule_type = 'reduce'`),
    ).toMatchObject(violates(CHECK_VIOLATION, 'preferences_rule_type_needs_ingredient'));
  });

  it('clears the rule type when an update removes the ingredient', async () => {
    expect(
      await attempt(actors.editor, 'update public.preferences set canonical_ingredient_id = null'),
    ).toEqual(ok(1));
    const { rows } = await db.query(
      'select canonical_ingredient_id, rule_type from public.preferences',
    );
    expect(rows).toEqual([{ canonical_ingredient_id: null, rule_type: null }]);
  });

  it('rejects an update that removes the ingredient and sets another rule type', async () => {
    expect(
      await attemptAsOwner(
        `update public.preferences set canonical_ingredient_id = null, rule_type = 'avoid_as_main'`,
      ),
    ).toMatchObject(violates(CHECK_VIOLATION, 'preferences_rule_type_needs_ingredient'));
  });

  it('defaults active to true', async () => {
    await db.query(`insert into public.preferences (rule_text) values ('another')`);
    const { rows } = await db.query<{ active: boolean }>(
      `select active from public.preferences where rule_text = 'another'`,
    );
    expect(rows).toEqual([{ active: true }]);
  });
});

describe.each([
  { table: 'preferences', column: 'rule_text', extra: '', prefix: 'preferences_rule_text' },
  {
    table: 'preference_notes',
    column: 'note_text',
    extra: ', expires_on',
    prefix: 'preference_notes_note_text',
  },
])('$table text limits', ({ table, column, extra, prefix }) => {
  const insert = (value: string) =>
    attemptAsOwner(
      `insert into public.${table} (${column}${extra}) values ($1${extra ? ', current_date' : ''})`,
      [value],
    );

  it.each([
    ['one character', 'x'],
    ['500 characters', 'x'.repeat(500)],
    ['padding around text', '  padded  '],
  ])('accepts %s', async (_name, value) => {
    expect(await insert(value)).toEqual(ok(1));
  });

  it.each([
    ['an empty string', ''],
    ['spaces only', '   '],
    ['whitespace characters only', ' \t\r\n '],
  ])('rejects %s', async (_name, value) => {
    expect(await insert(value)).toMatchObject(violates(CHECK_VIOLATION, `${prefix}_not_blank`));
  });

  it('rejects 501 characters', async () => {
    expect(await insert('x'.repeat(501))).toMatchObject(
      violates(CHECK_VIOLATION, `${prefix}_length`),
    );
  });

  it('counts characters, not bytes', async () => {
    expect(await insert('é'.repeat(500))).toEqual(ok(1));
  });

  it('rejects null', async () => {
    expect(await insert(null as unknown as string)).toMatchObject({
      status: 'error',
      code: NOT_NULL_VIOLATION,
    });
  });

  it('rejects an update to blank text', async () => {
    expect(
      await attempt(actors.admin, `update public.${table} set ${column} = '  '`),
    ).toMatchObject(violates(CHECK_VIOLATION, `${prefix}_not_blank`));
  });
});

describe('preference_notes checks', () => {
  it('requires expires_on', async () => {
    expect(
      await attemptAsOwner(`insert into public.preference_notes (note_text) values ('x')`),
    ).toMatchObject({ status: 'error', code: NOT_NULL_VIOLATION });
  });

  it('rejects an invalid date', async () => {
    expect(
      await attemptAsOwner(
        `insert into public.preference_notes (note_text, expires_on) values ('x', '2026-02-30')`,
      ),
    ).toMatchObject({ status: 'error', code: '22008' });
  });
});

// ---------------------------------------------------------------------
// active_preference_notes view
// ---------------------------------------------------------------------

describe('active_preference_notes view', () => {
  beforeEach(async () => {
    await db.exec(`
      delete from public.preference_notes;
      insert into public.preference_notes (note_text, expires_on) values
        ('expired', current_date - 1),
        ('today', current_date),
        ('later', current_date + 7);
    `);
  });

  const notesIn = async (actor: Actor) =>
    (
      await queryAs<{ note_text: string }>(
        db,
        actor,
        'select note_text from public.active_preference_notes order by expires_on',
      )
    ).rows.map((row) => row.note_text);

  it.each(['admin', 'editor'] as const)(
    'lists notes that expire today or later for %s',
    async (name) => {
      expect(await notesIn(actors[name])).toEqual(['today', 'later']);
    },
  );

  it('keeps expired rows in the table', async () => {
    const { rows } = await db.query<{ n: number }>(
      'select count(*)::int as n from public.preference_notes',
    );
    expect(rows[0]!.n).toBe(3);
  });

  it.each(['groceries', 'outsider'] as const)('shows %s no rows, as RLS requires', async (name) => {
    expect(await notesIn(actors[name])).toEqual([]);
  });

  it('is denied to anon', async () => {
    expect(
      await attempt(anon, 'select count(*)::int as n from public.active_preference_notes'),
    ).toMatchObject(denied);
  });

  it('lets service_role read it', async () => {
    expect(await notesIn(service)).toEqual(['today', 'later']);
  });

  it('is read only for every API role', async () => {
    for (const actor of [...Object.values(actors), service]) {
      expect(
        await attempt(actor, `update public.active_preference_notes set note_text = 'x'`),
      ).toMatchObject(denied);
      expect(await attempt(actor, 'delete from public.active_preference_notes')).toMatchObject(
        denied,
      );
    }
  });

  it('runs with the caller rights (security_invoker)', async () => {
    const { rows } = await db.query<{ options: string[] | null }>(
      `select c.reloptions as options from pg_class c
       where c.oid = 'public.active_preference_notes'::regclass`,
    );
    expect(rows[0]!.options).toContain('security_invoker=true');
  });
});

// ---------------------------------------------------------------------
// Privileges and documentation
// ---------------------------------------------------------------------

describe('privileges and comments', () => {
  const objects = [
    'public.household_settings',
    'public.preferences',
    'public.preference_notes',
    'public.active_preference_notes',
  ];

  it.each(objects)('grants anon nothing on %s', async (name) => {
    const { rows } = await db.query<{ any: boolean }>(
      `select has_table_privilege('anon', $1, 'select, insert, update, delete, truncate, references, trigger')
           or has_any_column_privilege('anon', $1, 'select, insert, update, references') as any`,
      [name],
    );
    expect(rows[0]!.any).toBe(false);
  });

  it.each(objects)('grants no API role truncate, references, or trigger on %s', async (name) => {
    const { rows } = await db.query<{ any: boolean }>(
      `select bool_or(has_table_privilege(r, $1, 'truncate, references, trigger')) as any
       from unnest(array['anon', 'authenticated', 'service_role']) as r`,
      [name],
    );
    expect(rows[0]!.any).toBe(false);
  });

  it.each(['public.household_settings', 'public.preferences', 'public.preference_notes'])(
    'turns on row level security for %s',
    async (name) => {
      const { rows } = await db.query<{ relrowsecurity: boolean }>(
        'select relrowsecurity from pg_class where oid = $1::regclass',
        [name],
      );
      expect(rows).toEqual([{ relrowsecurity: true }]);
    },
  );

  it.each(['public.is_weekday_set(smallint[])'])(
    'limits execute on %s to the writing roles',
    async (fn) => {
      const { rows } = await db.query<{ role: string; allowed: boolean }>(
        `select r as role, has_function_privilege(r, $1, 'execute') as allowed
       from unnest(array['anon', 'authenticated', 'service_role']) as r order by r`,
        [fn],
      );
      expect(rows).toEqual([
        { role: 'anon', allowed: false },
        { role: 'authenticated', allowed: true },
        { role: 'service_role', allowed: true },
      ]);
    },
  );

  it('grants no API role execute on the trigger function', async () => {
    const { rows } = await db.query<{ allowed: boolean }>(
      `select bool_or(has_function_privilege(r, 'public.preferences_clear_rule_type()', 'execute'))
         as allowed
       from unnest(array['anon', 'authenticated', 'service_role']) as r`,
    );
    expect(rows[0]!.allowed).toBe(false);
  });

  it('comments on every column of the three tables', async () => {
    const { rows } = await db.query<{ relname: string; attname: string }>(
      `select c.relname, a.attname
       from pg_class c
       join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
       where c.oid in ('public.household_settings'::regclass, 'public.preferences'::regclass,
                       'public.preference_notes'::regclass)
         and col_description(c.oid, a.attnum) is null`,
    );
    expect(rows).toEqual([]);
  });

  it('states on preferences that they never change grocery additions', async () => {
    const { rows } = await db.query<{ description: string }>(
      `select obj_description('public.preferences'::regclass, 'pg_class') as description`,
    );
    expect(rows[0]!.description).toMatch(/guide which recipes are suggested/);
    expect(rows[0]!.description).toMatch(/never change grocery additions/);
  });
});
