import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, asActor, createAuthUser, queryAs, service, user, type Actor } from './rls';

// Tests for the household time zone: the timezone column, its name check,
// household_today(), and the active notes view that uses it. The time zones
// below are neutral test inputs. No household value is stored anywhere.

const INSUFFICIENT_PRIVILEGE = '42501';
const CHECK_VIOLATION = '23514';
const INVALID_PARAMETER_VALUE = '22023';

const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  editor: '00000000-0000-4000-8000-00000000000e',
  groceries: '00000000-0000-4000-8000-000000000009',
  outsider: '00000000-0000-4000-8000-000000000000',
};

const actors = {
  admin: user(ids.admin),
  editor: user(ids.editor),
  groceries: user(ids.groceries),
  outsider: user(ids.outsider),
  anon,
} satisfies Record<string, Actor>;

type ActorName = keyof typeof actors;

// Far apart on purpose: UTC+14 and UTC-12 never share a calendar date, and
// at least one of them differs from the UTC date at any instant.
const FAR_AHEAD = 'Pacific/Kiritimati';
const FAR_BEHIND = 'Etc/GMT+12';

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

async function capture(run: () => Promise<{ affectedRows?: number }>): Promise<Outcome> {
  try {
    const result = await run();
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

const attempt = (actor: Actor, sql: string, params: unknown[] = []) =>
  capture(() => queryAs(db, actor, sql, params));
/** Run as the table owner (postgres), which skips RLS and privileges. */
const attemptAsOwner = (sql: string, params: unknown[] = []) =>
  capture(() => db.query(sql, params));

const ok = (rows: number) => ({ status: 'ok', rows });
const denied = { status: 'error', code: INSUFFICIENT_PRIVILEGE };

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  for (const id of Object.values(ids)) await createAuthUser(db, id);
}, 60_000);

beforeEach(async () => {
  await db.exec(`
    truncate public.members, public.preference_notes cascade;
    update public.household_settings set timezone = null;
  `);
  await db.query(
    `insert into public.members (user_id, role) values ($1, 'admin'), ($2, 'editor'), ($3, 'groceries')`,
    [ids.admin, ids.editor, ids.groceries],
  );
});

afterAll(async () => {
  await db.close();
});

const setZone = (zone: string | null) =>
  db.query('update public.household_settings set timezone = $1', [zone]);

const storedZone = async () =>
  (await db.query<{ timezone: string | null }>('select timezone from public.household_settings'))
    .rows[0]!.timezone;

// ---------------------------------------------------------------------
// The column and its name check
// ---------------------------------------------------------------------

describe('household_settings.timezone', () => {
  it('is nullable and ships unset', async () => {
    const { rows } = await db.query<{ is_nullable: string; column_default: string | null }>(
      `select is_nullable, column_default from information_schema.columns
       where table_schema = 'public' and table_name = 'household_settings'
         and column_name = 'timezone'`,
    );
    expect(rows).toEqual([{ is_nullable: 'YES', column_default: null }]);
    expect(await storedZone()).toBeNull();
  });

  it('has a comment that says what null means', async () => {
    const { rows } = await db.query<{ description: string }>(
      `select col_description('public.household_settings'::regclass, a.attnum) as description
       from pg_attribute a
       where a.attrelid = 'public.household_settings'::regclass and a.attname = 'timezone'`,
    );
    expect(rows[0]!.description).toMatch(/IANA time zone/);
    expect(rows[0]!.description).toMatch(/Null means UTC/);
  });

  it.each(['UTC', 'Pacific/Auckland', 'America/Los_Angeles', FAR_BEHIND, 'Asia/Kolkata'])(
    'accepts the zone %s',
    async (zone) => {
      expect(
        await attemptAsOwner('update public.household_settings set timezone = $1', [zone]),
      ).toEqual(ok(1));
      expect(await storedZone()).toBe(zone);
    },
  );

  it('accepts null and clears a zone', async () => {
    await setZone('Pacific/Auckland');
    expect(await attemptAsOwner('update public.household_settings set timezone = null')).toEqual(
      ok(1),
    );
    expect(await storedZone()).toBeNull();
  });

  it.each([
    ['a made-up name', 'Mars/Olympus_Mons'],
    ['an empty string', ''],
    ['spaces only', '   '],
    ['a different case', 'america/new_york'],
    ['trailing space', 'Pacific/Auckland '],
    ['a UTC offset', '+05:00'],
    ['text that looks like SQL', `UTC'; drop table public.members; --`],
    ['65 characters', 'x'.repeat(65)],
  ])('rejects %s with a clear error', async (_name, zone) => {
    const result = await attemptAsOwner('update public.household_settings set timezone = $1', [
      zone,
    ]);
    expect(result).toMatchObject({ status: 'error', code: INVALID_PARAMETER_VALUE });
    expect((result as { message: string }).message).toMatch(/^unknown time zone name/);
    expect(await storedZone()).toBeNull();
  });

  it('checks the name on insert too', async () => {
    await db.exec(
      'alter table public.household_settings disable trigger household_settings_set_updated_at',
    );
    try {
      await db.exec('create temp table settings_backup as select * from public.household_settings');
      await db.exec('delete from public.household_settings');
      expect(
        await attemptAsOwner(
          `insert into public.household_settings (id, timezone) values (true, 'Nope/Nope')`,
        ),
      ).toMatchObject({ status: 'error', code: INVALID_PARAMETER_VALUE });
      expect(
        await attemptAsOwner(
          `insert into public.household_settings (id, timezone) values (true, 'UTC')`,
        ),
      ).toEqual(ok(1));
    } finally {
      await db.exec('delete from public.household_settings');
      await db.exec('insert into public.household_settings select * from settings_backup');
      await db.exec('drop table settings_backup');
      await db.exec(
        'alter table public.household_settings enable trigger household_settings_set_updated_at',
      );
    }
    expect(await storedZone()).toBeNull();
  });

  describe('check constraints', () => {
    // A row trigger runs before check constraints, so the trigger hides the
    // checks. Turn it off to reach them. They are a second line of defence.
    const withoutTrigger = async (run: () => Promise<void>) => {
      await db.exec(
        'alter table public.household_settings disable trigger household_settings_check_timezone',
      );
      try {
        await run();
      } finally {
        await db.exec(
          'alter table public.household_settings enable trigger household_settings_check_timezone',
        );
      }
    };

    it.each([
      ['an empty string', '', 'household_settings_timezone_not_blank'],
      ['spaces only', '   ', 'household_settings_timezone_not_blank'],
      ['65 characters', 'x'.repeat(65), 'household_settings_timezone_length'],
    ])('rejects %s', async (_name, zone, constraint) => {
      await withoutTrigger(async () => {
        expect(
          await attemptAsOwner('update public.household_settings set timezone = $1', [zone]),
        ).toMatchObject({ status: 'error', code: CHECK_VIOLATION, constraint });
      });
    });

    it('accepts 64 characters and null', async () => {
      await withoutTrigger(async () => {
        expect(
          await attemptAsOwner('update public.household_settings set timezone = $1', [
            'x'.repeat(64),
          ]),
        ).toEqual(ok(1));
        expect(
          await attemptAsOwner('update public.household_settings set timezone = null'),
        ).toEqual(ok(1));
      });
    });
  });

  it('does not check an unchanged value, so other settings stay editable', async () => {
    // Put a name in that the trigger would refuse, as if a later time zone
    // database had dropped it.
    await db.exec(`
      alter table public.household_settings disable trigger household_settings_check_timezone;
      update public.household_settings set timezone = 'Gone/Zone';
      alter table public.household_settings enable trigger household_settings_check_timezone;
    `);
    expect(await attempt(actors.admin, 'update public.household_settings set adults = 2')).toEqual(
      ok(1),
    );
    expect(
      await attempt(actors.admin, 'update public.household_settings set timezone = timezone'),
    ).toEqual(ok(1));
    expect(
      await attempt(actors.admin, `update public.household_settings set timezone = 'Other/Gone'`),
    ).toMatchObject({ status: 'error', code: INVALID_PARAMETER_VALUE });
  });

  it('grants no API role execute on the trigger function', async () => {
    const { rows } = await db.query<{ allowed: boolean }>(
      `select bool_or(has_function_privilege(r, 'public.household_settings_check_timezone()', 'execute'))
         as allowed
       from unnest(array['anon', 'authenticated', 'service_role']) as r`,
    );
    expect(rows[0]!.allowed).toBe(false);
  });
});

// ---------------------------------------------------------------------
// Who can write the column
// ---------------------------------------------------------------------

describe('timezone access by role', () => {
  const update = `update public.household_settings set timezone = 'Pacific/Auckland'`;

  it.each([
    ['admin', ok(1)],
    ['editor', ok(1)],
    ['groceries', ok(0)],
    ['outsider', ok(0)],
    ['anon', denied],
  ] as [ActorName, object][])('%s: update gives %j', async (name, expected) => {
    expect(await attempt(actors[name], update)).toMatchObject(expected);
  });

  it.each(['admin', 'editor'] as const)('%s can save and clear a zone', async (name) => {
    expect(
      await attempt(actors[name], `update public.household_settings set timezone = 'UTC'`),
    ).toEqual(ok(1));
    expect(await storedZone()).toBe('UTC');
    expect(
      await attempt(actors[name], 'update public.household_settings set timezone = null'),
    ).toEqual(ok(1));
    expect(await storedZone()).toBeNull();
  });

  it.each(['admin', 'editor'] as const)('%s gets a clear error for a bad name', async (name) => {
    expect(
      await attempt(actors[name], `update public.household_settings set timezone = 'Nope/Nope'`),
    ).toMatchObject({ status: 'error', code: INVALID_PARAMETER_VALUE });
  });

  it('refuses service_role', async () => {
    expect(await attempt(service, update)).toMatchObject(denied);
  });

  it('leaves the zone untouched after blocked writes', async () => {
    for (const name of ['groceries', 'outsider', 'anon'] as const) {
      await attempt(actors[name], update);
    }
    expect(await storedZone()).toBeNull();
  });

  it.each(['admin', 'editor'] as const)('lets %s read it', async (name) => {
    await setZone('Asia/Kolkata');
    const { rows } = await queryAs<{ timezone: string }>(
      db,
      actors[name],
      'select timezone from public.household_settings',
    );
    expect(rows).toEqual([{ timezone: 'Asia/Kolkata' }]);
  });

  it('does not let service_role read it', async () => {
    expect(await attempt(service, 'select timezone from public.household_settings')).toMatchObject(
      denied,
    );
  });

  it.each(['groceries', 'outsider'] as const)('hides it from %s', async (name) => {
    await setZone('Asia/Kolkata');
    const { rows } = await queryAs(
      db,
      actors[name],
      'select timezone from public.household_settings',
    );
    expect(rows).toEqual([]);
  });

  it('hides it from anon', async () => {
    expect(await attempt(anon, 'select timezone from public.household_settings')).toMatchObject(
      denied,
    );
  });
});

// ---------------------------------------------------------------------
// household_today()
// ---------------------------------------------------------------------

describe('household_today() definition', () => {
  it('is stable, runs as the caller, and has an empty search path', async () => {
    const { rows } = await db.query<{
      provolatile: string;
      prosecdef: boolean;
      proconfig: string[];
      rettype: string;
      description: string;
    }>(
      `select provolatile, prosecdef, proconfig, prorettype::regtype::text as rettype,
              obj_description(oid, 'pg_proc') as description
       from pg_proc where oid = 'public.household_today()'::regprocedure`,
    );
    const fn = rows[0]!;
    expect(fn.provolatile).toBe('s');
    expect(fn.prosecdef).toBe(false);
    expect(fn.proconfig).toEqual(['search_path=""']);
    expect(fn.rettype).toBe('date');
    expect(fn.description).toMatch(/UTC date/);
  });

  it('limits execute to authenticated', async () => {
    const { rows } = await db.query<{ role: string; allowed: boolean }>(
      `select r as role, has_function_privilege(r, 'public.household_today()', 'execute') as allowed
       from unnest(array['anon', 'authenticated', 'service_role']) as r order by r`,
    );
    expect(rows).toEqual([
      { role: 'anon', allowed: false },
      { role: 'authenticated', allowed: true },
      { role: 'service_role', allowed: false },
    ]);
  });

  it('is not executable by anon, even by call', async () => {
    expect(await attempt(anon, 'select public.household_today()')).toMatchObject(denied);
  });
});

describe('household_today() at the real current time', () => {
  const read = (actor: Actor) =>
    asActor(db, actor, async (tx) => {
      const { rows } = await tx.query<{
        today: string;
        utc: string;
        ahead: string;
        behind: string;
      }>(
        `select public.household_today()::text as today,
                (now() at time zone 'UTC')::date::text as utc,
                (now() at time zone '${FAR_AHEAD}')::date::text as ahead,
                (now() at time zone '${FAR_BEHIND}')::date::text as behind`,
      );
      return rows[0]!;
    });

  it('is the UTC date when no zone is set', async () => {
    const row = await read(actors.admin);
    expect(row.today).toBe(row.utc);
  });

  it.each([
    ['ahead', FAR_AHEAD],
    ['behind', FAR_BEHIND],
  ] as const)('is the date in a zone far %s of UTC', async (key, zone) => {
    await setZone(zone);
    const row = await read(actors.editor);
    expect(row.today).toBe(row[key]);
  });

  it('differs between two zones 26 hours apart', async () => {
    await setZone(FAR_AHEAD);
    const ahead = (await read(actors.admin)).today;
    await setZone(FAR_BEHIND);
    const behind = (await read(actors.admin)).today;
    expect(ahead).not.toBe(behind);
  });

  it('gives a caller who cannot read the settings the UTC date', async () => {
    // At least one of the two zones differs from UTC at any instant.
    for (const zone of [FAR_AHEAD, FAR_BEHIND]) {
      await setZone(zone);
      for (const name of ['groceries', 'outsider'] as const) {
        const row = await read(actors[name]);
        expect(row.today).toBe(row.utc);
      }
    }
    await setZone(FAR_AHEAD);
    const admin = await read(actors.admin);
    await setZone(FAR_BEHIND);
    const adminBehind = await read(actors.admin);
    expect([admin.today, adminBehind.today].some((today) => today !== admin.utc)).toBe(true);
  });

  it('is not executable by service_role', async () => {
    expect(await attempt(service, 'select public.household_today()')).toMatchObject(denied);
  });
});

// PGlite cannot change what now() returns, and a function that sets
// search_path = '' cannot be shadowed. So the instant tests below take the
// REAL function body from the catalog, swap `now()` for a fixed timestamp,
// and install that copy in a test schema. Everything else in the body is the
// migration's own text. If the body ever stops containing `now()`, the
// helper throws instead of silently testing nothing.
describe('household_today() at a fixed instant', () => {
  async function installPinned(instant: string): Promise<void> {
    const { rows } = await db.query<{ definition: string }>(
      `select pg_get_functiondef('public.household_today()'::regprocedure) as definition`,
    );
    const original = rows[0]!.definition;
    const withName = original.replace(
      'FUNCTION public.household_today()',
      'FUNCTION pinned.household_today()',
    );
    const pinned = withName.replace(/\bnow\(\)/g, `timestamptz '${instant}'`);
    if (withName === original || pinned === withName) {
      throw new Error('could not pin household_today(): unexpected function definition');
    }
    await db.exec(`
      drop schema if exists pinned cascade;
      create schema pinned;
      grant usage on schema pinned to authenticated;
      ${pinned};
      grant execute on function pinned.household_today() to authenticated;
    `);
  }

  const todayAt = async (instant: string, zone: string | null, actor: Actor = actors.admin) => {
    await setZone(zone);
    await installPinned(instant);
    const { rows } = await queryAs<{ today: string }>(
      db,
      actor,
      'select pinned.household_today()::text as today',
    );
    return rows[0]!.today;
  };

  afterAll(async () => {
    await db.exec('drop schema if exists pinned cascade');
  });

  it.each([
    // Late evening in UTC: zones east of UTC are already on the next day.
    ['2026-11-16T23:30:00Z', null, '2026-11-16'],
    ['2026-11-16T23:30:00Z', 'UTC', '2026-11-16'],
    ['2026-11-16T23:30:00Z', 'Pacific/Auckland', '2026-11-17'],
    ['2026-11-16T23:30:00Z', FAR_AHEAD, '2026-11-17'],
    ['2026-11-16T23:30:00Z', 'Asia/Kolkata', '2026-11-17'],
    ['2026-11-16T23:30:00Z', 'America/Los_Angeles', '2026-11-16'],
    ['2026-11-16T23:30:00Z', FAR_BEHIND, '2026-11-16'],
    // Early morning in UTC: zones west of UTC are still on the day before.
    ['2026-11-16T03:30:00Z', null, '2026-11-16'],
    ['2026-11-16T03:30:00Z', 'America/Los_Angeles', '2026-11-15'],
    ['2026-11-16T03:30:00Z', FAR_BEHIND, '2026-11-15'],
    ['2026-11-16T03:30:00Z', 'Pacific/Auckland', '2026-11-16'],
    // Local midnight, either side, in a zone that is UTC-5 in winter.
    ['2026-11-02T04:59:59Z', 'America/New_York', '2026-11-01'],
    ['2026-11-02T05:00:00Z', 'America/New_York', '2026-11-02'],
    // Daylight saving starts 2026-03-08 and ends 2026-11-01 in that zone.
    ['2026-03-08T04:59:59Z', 'America/New_York', '2026-03-07'],
    ['2026-03-08T05:00:00Z', 'America/New_York', '2026-03-08'],
    ['2026-03-09T03:59:59Z', 'America/New_York', '2026-03-08'],
    ['2026-03-09T04:00:00Z', 'America/New_York', '2026-03-09'],
    ['2026-11-01T03:59:59Z', 'America/New_York', '2026-10-31'],
    ['2026-11-01T04:00:00Z', 'America/New_York', '2026-11-01'],
    // Year end.
    ['2026-12-31T23:59:59Z', 'UTC', '2026-12-31'],
    ['2026-12-31T23:59:59Z', 'Pacific/Auckland', '2027-01-01'],
  ])('at %s with zone %s the date is %s', async (instant, zone, expected) => {
    expect(await todayAt(instant, zone)).toBe(expected);
  });

  it('gives the UTC date to a caller who cannot read the settings', async () => {
    expect(await todayAt('2026-11-16T23:30:00Z', 'Pacific/Auckland', actors.admin)).toBe(
      '2026-11-17',
    );
    for (const name of ['groceries', 'outsider'] as const) {
      expect(await todayAt('2026-11-16T23:30:00Z', 'Pacific/Auckland', actors[name])).toBe(
        '2026-11-16',
      );
    }
  });

  it('refuses to pin when the definition changes shape', async () => {
    // Guards the helper itself: a pinned copy must differ from the original.
    await installPinned('2026-11-16T23:30:00Z');
    const { rows } = await db.query<{ definition: string }>(
      `select pg_get_functiondef('pinned.household_today()'::regprocedure) as definition`,
    );
    expect(rows[0]!.definition).toContain(`timestamptz '2026-11-16T23:30:00Z'`);
    expect(rows[0]!.definition).not.toMatch(/\bnow\(\)/);
  });
});

// ---------------------------------------------------------------------
// active_preference_notes view
// ---------------------------------------------------------------------

describe('active_preference_notes uses the household date', () => {
  // One note per day around the UTC date. Each note's text is its own
  // expiry date, so a test can compare it with the date the view used.
  beforeEach(async () => {
    await db.exec(`
      insert into public.preference_notes (note_text, expires_on)
      select d::date::text, d::date
      from generate_series(
        (now() at time zone 'UTC')::date - 3,
        (now() at time zone 'UTC')::date + 3,
        interval '1 day'
      ) as g(d);
    `);
  });

  const read = (actor: Actor) =>
    asActor(db, actor, async (tx) => {
      const { rows } = await tx.query<{ today: string; active: string[] }>(
        `select public.household_today()::text as today,
                (select coalesce(array_agg(note_text order by expires_on), '{}')
                 from public.active_preference_notes) as active`,
      );
      return rows[0]!;
    });

  it('shows notes that expire today or later in the UTC date with no zone', async () => {
    const { today, active } = await read(actors.admin);
    expect(active.length).toBeGreaterThan(0);
    expect(active.every((date) => date >= today)).toBe(true);
    expect(active[0]).toBe(today);
  });

  it.each([FAR_AHEAD, FAR_BEHIND, 'UTC'])(
    'keeps exactly the notes dated on or after today in %s',
    async (zone) => {
      await setZone(zone);
      for (const name of ['admin', 'editor'] as const) {
        const { today, active } = await read(actors[name]);
        const expected = (
          await db.query<{ note_text: string }>(
            'select note_text from public.preference_notes where expires_on >= $1 order by expires_on',
            [today],
          )
        ).rows.map((row) => row.note_text);
        expect(active).toEqual(expected);
        expect(active[0]).toBe(today);
      }
    },
  );

  it('drops a note at the end of its last day in the household zone', async () => {
    await setZone(FAR_AHEAD);
    const ahead = await read(actors.admin);
    await setZone(FAR_BEHIND);
    const behind = await read(actors.admin);
    // The two zones are on different dates, so the lists differ.
    expect(ahead.today).not.toBe(behind.today);
    expect(ahead.active).not.toEqual(behind.active);
    expect(ahead.active.length).toBeLessThan(behind.active.length);
  });

  it('keeps hiding notes from groceries and outsiders, with or without a zone', async () => {
    for (const zone of [null, FAR_AHEAD]) {
      await setZone(zone);
      for (const name of ['groceries', 'outsider'] as const) {
        expect((await read(actors[name])).active).toEqual([]);
      }
    }
  });
});

describe('active_preference_notes stays intact', () => {
  it('still runs with the caller rights (security_invoker)', async () => {
    const { rows } = await db.query<{ options: string[] | null }>(
      `select reloptions as options from pg_class where oid = 'public.active_preference_notes'::regclass`,
    );
    expect(rows[0]!.options).toContain('security_invoker=true');
  });

  it('keeps its columns, in order', async () => {
    const { rows } = await db.query<{ column_name: string }>(
      `select column_name from information_schema.columns
       where table_schema = 'public' and table_name = 'active_preference_notes'
       order by ordinal_position`,
    );
    expect(rows.map((row) => row.column_name)).toEqual([
      'id',
      'note_text',
      'expires_on',
      'created_by',
      'created_at',
      'updated_at',
    ]);
  });

  it('filters on household_today(), not current_date', async () => {
    const { rows } = await db.query<{ definition: string }>(
      `select pg_get_viewdef('public.active_preference_notes'::regclass) as definition`,
    );
    expect(rows[0]!.definition).toContain('household_today()');
    expect(rows[0]!.definition).not.toMatch(/current_date/i);
  });

  it('keeps a comment that names the household date', async () => {
    const { rows } = await db.query<{ description: string }>(
      `select obj_description('public.active_preference_notes'::regclass, 'pg_class') as description`,
    );
    expect(rows[0]!.description).toMatch(/household date/);
  });

  it('grants select only, to authenticated', async () => {
    const { rows } = await db.query<{ role: string; privileges: string[] }>(
      `select r as role,
              array(select p from unnest(array['select', 'insert', 'update', 'delete',
                                               'truncate', 'references', 'trigger']) as p
                    where has_table_privilege(r, 'public.active_preference_notes', p)
                    order by p) as privileges
       from unnest(array['anon', 'authenticated', 'service_role']) as r order by r`,
    );
    expect(rows).toEqual([
      { role: 'anon', privileges: [] },
      { role: 'authenticated', privileges: ['select'] },
      { role: 'service_role', privileges: [] },
    ]);
  });

  it('is still denied to anon', async () => {
    expect(
      await attempt(anon, 'select count(*)::int as n from public.active_preference_notes'),
    ).toMatchObject(denied);
  });
});
