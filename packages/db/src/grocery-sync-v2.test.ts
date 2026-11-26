import { formatLineNotes, formatLineTitle } from '@beryl/core';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, asActor, createAuthUser, queryAs, service, user, type Actor } from './rls';

// Tests for the grocery sync v2 functions: the pull (issue #126) and the
// push (#125).

const INSUFFICIENT_PRIVILEGE = '42501';
const INVALID_AUTHORIZATION = '28000';

// Fixed ids keep the fixtures readable. They are random, not real users.
const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  deviceA: '70000000-0000-4000-8000-0000000000a1',
  deviceB: '70000000-0000-4000-8000-0000000000b1',
  recipes: '70000000-0000-4000-8000-0000000000c1',
  revoked: '70000000-0000-4000-8000-0000000000d1',
  recipe1: '90000000-0000-4000-8000-000000000001',
  recipe2: '90000000-0000-4000-8000-000000000002',
};

const hashes = {
  a: 'a'.repeat(64),
  b: 'b'.repeat(64),
  recipes: 'c'.repeat(64),
  revoked: 'd'.repeat(64),
  unknown: 'e'.repeat(64),
};

/** Line ids: 8xxx...0001 and so on, so that order by created_at is plain. */
const lineId = (n: number): string => `80000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb();
  await createAuthUser(db, ids.admin);
}, 60_000);

afterAll(async () => {
  await db.close();
});

interface PullItem {
  id: string;
  title: string;
  notes: string;
  urlPath: string;
}
interface PullResult {
  items: PullItem[];
  more: boolean;
}

async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows;
}

async function pull(hash: string, max?: number | null): Promise<PullResult> {
  const result =
    max === undefined
      ? await db.query<{ r: PullResult }>(`select public.grocery_sync_pull_v2($1) as r`, [hash])
      : await db.query<{ r: PullResult }>(`select public.grocery_sync_pull_v2($1, $2) as r`, [
          hash,
          max,
        ]);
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

/** Adds a line. `created` is minutes after a fixed start, so order is exact. */
async function addLine(
  n: number,
  fields: {
    title?: string;
    status?: string;
    device?: string | null;
    claimedMinutesAgo?: number;
    amountText?: string | null;
    urlPath?: string | null;
    listName?: string | null;
  } = {},
): Promise<string> {
  const id = lineId(n);
  const status = fields.status ?? 'pending';
  const claimed = status === 'claimed';
  await db.query(
    `insert into public.grocery_queue
       (id, title, status, claimed_device_id, claimed_at, amount_text, url_path, created_at,
        list_name)
     values ($1, $2, $3::public.grocery_line_status, $4,
             case when $5::boolean then now() - make_interval(mins => $6::int) end,
             $7, $8, timestamptz '2026-11-22 09:00:00+00' + make_interval(mins => $9::int), $10)`,
    [
      id,
      fields.title ?? `Line ${n}`,
      status,
      claimed ? (fields.device ?? ids.deviceA) : null,
      claimed,
      fields.claimedMinutesAgo ?? 0,
      fields.amountText ?? null,
      fields.urlPath === undefined ? '/plan' : fields.urlPath,
      n,
      fields.listName ?? null,
    ],
  );
  return id;
}

beforeEach(async () => {
  await db.exec(`
    truncate public.members, public.grocery_devices, public.grocery_queue,
      public.recipes cascade;
  `);
  await db.query(`insert into public.members (user_id, role) values ($1, 'admin')`, [ids.admin]);
  await db.query(
    `insert into public.grocery_devices (id, name, token_hash, created_by, purpose)
     values ($1, 'Phone A', $2, $5, 'sync'),
            ($3, 'Phone B', $4, $5, 'sync')`,
    [ids.deviceA, hashes.a, ids.deviceB, hashes.b, ids.admin],
  );
  await db.query(
    `insert into public.grocery_devices (id, name, token_hash, created_by, purpose)
     values ($1, 'Recipes phone', $2, $3, 'recipes')`,
    [ids.recipes, hashes.recipes, ids.admin],
  );
  await db.query(
    `insert into public.grocery_devices (id, name, token_hash, created_by, purpose)
     values ($1, 'Old phone', $2, $3, 'sync')`,
    [ids.revoked, hashes.revoked, ids.admin],
  );
  // Revoking deletes the row: the token is unknown from then on.
  await db.query(`delete from public.grocery_devices where id = $1`, [ids.revoked]);
  await db.query(`insert into public.recipes (id, title) values ($1, 'Dal'), ($2, 'Chilli')`, [
    ids.recipe1,
    ids.recipe2,
  ]);
});

describe('pull', () => {
  describe('claims', () => {
    it('gives a pending line to the first device and nothing to the second', async () => {
      const id = await addLine(1);
      const a = await pull(hashes.a);
      expect(a.items.map((i) => i.id)).toEqual([id]);
      expect(await pull(hashes.b)).toEqual({ items: [], more: false });
    });

    it('records the claim: status, device, time', async () => {
      const id = await addLine(1);
      // Backdate status_at so the test proves that the pull wrote it.
      await db.query(
        `update public.grocery_queue set status_at = now() - interval '1 day' where id = $1`,
        [id],
      );
      await pull(hashes.a);
      expect(
        await rows(
          `select status::text, claimed_device_id,
                  now() - claimed_at < interval '1 minute' as claimed_now,
                  now() - status_at < interval '1 minute' as status_now
           from public.grocery_queue where id = $1`,
          [id],
        ),
      ).toEqual([
        { status: 'claimed', claimed_device_id: ids.deviceA, claimed_now: true, status_now: true },
      ]);
    });

    it('gives the claiming device the same line again', async () => {
      const id = await addLine(1);
      expect((await pull(hashes.a)).items.map((i) => i.id)).toEqual([id]);
      expect((await pull(hashes.a)).items.map((i) => i.id)).toEqual([id]);
    });

    it.each([
      ['fresh claim by another device', 5, false],
      ['claim just under 10 minutes old', 9, false],
      ['claim 11 minutes old', 11, true],
    ])('%s: B gets the line = %s', async (_name, minutes, expected) => {
      const id = await addLine(1, {
        status: 'claimed',
        device: ids.deviceA,
        claimedMinutesAgo: minutes,
      });
      const b = await pull(hashes.b);
      expect(b.items.map((i) => i.id)).toEqual(expected ? [id] : []);
      if (expected) {
        expect(
          await rows(`select claimed_device_id from public.grocery_queue where id = $1`, [id]),
        ).toEqual([{ claimed_device_id: ids.deviceB }]);
      }
    });

    it('frees a fresh claim at once when its device is deleted (revoked)', async () => {
      const id = await addLine(1, { status: 'claimed', device: ids.deviceA, claimedMinutesAgo: 1 });
      expect(await pull(hashes.b)).toEqual({ items: [], more: false });
      await db.query(`delete from public.grocery_devices where id = $1`, [ids.deviceA]);
      expect(
        await rows(
          `select status::text, claimed_device_id from public.grocery_queue where id = $1`,
          [id],
        ),
      ).toEqual([{ status: 'claimed', claimed_device_id: null }]);
      expect((await pull(hashes.b)).items.map((i) => i.id)).toEqual([id]);
      expect(await errorCode(pull(hashes.a))).toBe(INVALID_AUTHORIZATION);
    });

    it('lets A take the line back only after the claim expires', async () => {
      const id = await addLine(1);
      await pull(hashes.a);
      await db.query(
        `update public.grocery_queue set claimed_at = now() - interval '11 minutes' where id = $1`,
        [id],
      );
      expect((await pull(hashes.b)).items.map((i) => i.id)).toEqual([id]);
      expect(await pull(hashes.a)).toEqual({ items: [], more: false });
    });

    it('gives any device a claimed line whose claiming device was deleted', async () => {
      // claimed_device_id is on delete set null; grocery_queue_claimed_needs_time
      // asks only for claimed_at.
      const id = await addLine(1, { status: 'claimed', device: ids.deviceA });
      await db.query(`delete from public.grocery_devices where id = $1`, [ids.deviceA]);
      expect(
        await rows(`select claimed_device_id from public.grocery_queue where id = $1`, [id]),
      ).toEqual([{ claimed_device_id: null }]);
      expect((await pull(hashes.b)).items.map((i) => i.id)).toEqual([id]);
    });

    it('keeps status_at on a re-pull, and still refreshes the claim', async () => {
      const id = await addLine(1);
      await pull(hashes.a);
      await db.query(
        `update public.grocery_queue
         set claimed_at = now() - interval '9 minutes',
             status_at = now() - interval '9 minutes'
         where id = $1`,
        [id],
      );
      const [firstRow] = await rows<{ status_at: Date }>(
        `select status_at from public.grocery_queue where id = $1`,
        [id],
      );
      expect((await pull(hashes.a)).items.map((i) => i.id)).toEqual([id]);
      // The re-pull refreshed claimed_at: 2 more minutes back is 2 minutes old, not 11.
      await db.query(
        `update public.grocery_queue set claimed_at = claimed_at - interval '2 minutes' where id = $1`,
        [id],
      );
      expect(await pull(hashes.b)).toEqual({ items: [], more: false });
      expect(
        await rows<{ status_at: Date }>(
          `select status_at from public.grocery_queue where id = $1`,
          [id],
        ),
      ).toEqual([{ status_at: firstRow!.status_at }]);
    });

    it('moves status_at when another device takes an expired claim', async () => {
      const id = await addLine(1, {
        status: 'claimed',
        device: ids.deviceA,
        claimedMinutesAgo: 11,
      });
      await db.query(
        `update public.grocery_queue set status_at = now() - interval '1 day' where id = $1`,
        [id],
      );
      await pull(hashes.b);
      expect(
        await rows(
          `select now() - status_at < interval '1 minute' as fresh
           from public.grocery_queue where id = $1`,
          [id],
        ),
      ).toEqual([{ fresh: true }]);
    });

    it.each(['on_list', 'bought', 'removed'])('never returns a %s line', async (status) => {
      await addLine(1, { status });
      expect(await pull(hashes.a)).toEqual({ items: [], more: false });
      expect(
        await rows(`select status::text from public.grocery_queue where id = $1`, [lineId(1)]),
      ).toEqual([{ status }]);
    });
  });

  describe('cap and more', () => {
    it.each([
      // lines waiting, cap passed, lines returned, more
      [2, 3, 2, false],
      [101, null, 100, true],
      [3, 3, 3, false],
      [5, 3, 3, true],
      [3, 0, 1, true],
      [101, 1000, 100, true],
    ])('%i lines waiting, cap %s: returns %i, more %s', async (waiting, cap, got, more) => {
      for (let i = 1; i <= waiting; i++) await addLine(i);
      const result = await pull(hashes.a, cap);
      expect(result.items).toHaveLength(got);
      expect(result.more).toBe(more);
    });

    it('claims only the lines it returns', async () => {
      for (let i = 1; i <= 3; i++) await addLine(i);
      const first = await pull(hashes.a, 2);
      expect(first.items.map((i) => i.id)).toEqual([lineId(1), lineId(2)]);
      expect(first.more).toBe(true);
      expect(
        await rows(`select status::text from public.grocery_queue where id = $1`, [lineId(3)]),
      ).toEqual([{ status: 'pending' }]);
      const second = await pull(hashes.b, 2);
      expect(second.items.map((i) => i.id)).toEqual([lineId(3)]);
      expect(second.more).toBe(false);
    });

    it("returns oldest first, with this device's claims mixed in by age", async () => {
      await addLine(3);
      await addLine(1);
      await addLine(2, { status: 'claimed', device: ids.deviceA });
      expect((await pull(hashes.a)).items.map((i) => i.id)).toEqual([
        lineId(1),
        lineId(2),
        lineId(3),
      ]);
    });
  });

  describe('format', () => {
    it.each([
      ['Onions', '3', '/plan', 'Onions · 3'],
      ['Milk', null, '/recipes/abc', 'Milk'],
      ['Butter', '200 g + 2 tbsp', '/plan', 'Butter · 200 g + 2 tbsp'],
      ['Salt', '', '/plan', 'Salt'],
    ])('title %s, amount %s', async (title, amountText, urlPath, expected) => {
      const id = await addLine(1, { title, amountText, urlPath });
      const item = (await pull(hashes.a)).items[0]!;
      expect(item.title).toBe(expected);
      expect(item.title).toBe(formatLineTitle(title, amountText || null));
      expect(item.urlPath).toBe(`${urlPath}?line=${id}`);
    });

    it('falls back to /plan when the line has no path', async () => {
      const id = await addLine(1, { urlPath: null });
      expect((await pull(hashes.a)).items[0]!.urlPath).toBe(`/plan?line=${id}`);
    });

    it('returns exactly id, title, notes, and urlPath', async () => {
      await addLine(1);
      expect(Object.keys((await pull(hashes.a)).items[0]!).sort()).toEqual([
        'id',
        'notes',
        'title',
        'urlPath',
      ]);
    });

    it.each([
      ['no recipe', [], 'via Beryl'],
      ['one recipe', ['Dal'], 'via Beryl · Dal'],
      ['two recipes, by title', ['Dal', 'Chilli'], 'via Beryl · Chilli, Dal'],
    ])('notes with %s', async (_name, recipeIds, expected) => {
      await addLine(1);
      const titleToId: Record<string, string> = { Dal: ids.recipe1, Chilli: ids.recipe2 };
      for (const t of recipeIds) {
        await db.query(
          `insert into public.grocery_queue_recipes (queue_id, recipe_id) values ($1, $2)`,
          [lineId(1), titleToId[t]],
        );
      }
      const notes = (await pull(hashes.a)).items[0]!.notes;
      expect(notes).toBe(expected);
      // formatLineNotes takes the titles in the order the SQL sorts them.
      expect(notes).toBe(formatLineNotes([...recipeIds].sort()));
    });

    it.each([
      ['a long list is cut on a whole title', 100, 'Recipe number '],
      ['one over-long title leaves marker and ellipsis', 1, 'x'.repeat(600)],
    ])('notes: %s equal formatLineNotes', async (_name, count, base) => {
      await addLine(1);
      const titles =
        count === 1
          ? [base]
          : Array.from({ length: count }, (_, i) => `${base}${String(i).padStart(3, '0')}`);
      for (let i = 0; i < titles.length; i++) {
        const rid = `91000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
        await db.query(`insert into public.recipes (id, title) values ($1, $2)`, [rid, titles[i]]);
        await db.query(
          `insert into public.grocery_queue_recipes (queue_id, recipe_id) values ($1, $2)`,
          [lineId(1), rid],
        );
      }
      const notes = (await pull(hashes.a)).items[0]!.notes;
      expect(notes).toBe(formatLineNotes([...titles].sort()));
      expect(notes.length).toBeLessThanOrEqual(500);
      expect(notes.endsWith('…')).toBe(true);
    });

    it('sorts on the cleaned title, by code point, like formatLineNotes', async () => {
      await addLine(1);
      // Mixed case, a leading space, tabs, and double spaces. recipes.title cannot be
      // blank, so a blank title is checked on the helper below. The "C" collation puts "Zebra" before "apple".
      const titles = ['apple pie', 'Zebra stew', '  Bean  stew', 'Dal\t\tmakhani', 'Chilli'];
      for (let i = 0; i < titles.length; i++) {
        const rid = `92000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
        await db.query(`insert into public.recipes (id, title) values ($1, $2)`, [rid, titles[i]]);
        await db.query(
          `insert into public.grocery_queue_recipes (queue_id, recipe_id) values ($1, $2)`,
          [lineId(1), rid],
        );
      }
      const cleaned = titles.map((t) => t.replace(/\s+/g, ' ').trim());
      const notes = (await pull(hashes.a)).items[0]!.notes;
      expect(notes).toBe(formatLineNotes([...cleaned].sort()));
      expect(notes).toBe('via Beryl · Bean stew, Chilli, Dal makhani, Zebra stew, apple pie');
    });

    it.each([[['  ', 'Dal']], [['', ' \t ']], [['Dal', '', 'Chilli']]])(
      'helper drops blank titles like formatLineNotes: %j',
      async (titles) => {
        expect(await rows(`select public.grocery_format_notes($1::text[]) as n`, [titles])).toEqual(
          [{ n: formatLineNotes(titles) }],
        );
      },
    );
  });

  describe('device', () => {
    it('records the pull time', async () => {
      await pull(hashes.a);
      expect(
        await rows(
          `select last_used_at is not null as used, last_pull_at is not null as pulled
           from public.grocery_devices where id = $1`,
          [ids.deviceA],
        ),
      ).toEqual([{ used: true, pulled: true }]);
    });

    it.each([
      ['a recipes device', hashes.recipes],
      ['a deleted device', hashes.revoked],
      ['an unknown token', hashes.unknown],
      ['a malformed hash', 'not-a-hash'],
    ])('refuses %s', async (_name, hash) => {
      await addLine(1);
      expect(await errorCode(pull(hash))).toBe(INVALID_AUTHORIZATION);
      expect(
        await rows(`select status::text from public.grocery_queue where id = $1`, [lineId(1)]),
      ).toEqual([{ status: 'pending' }]);
    });
  });

  describe('grants', () => {
    it.each<[string, Actor, string]>([
      ['anon', anon, INSUFFICIENT_PRIVILEGE],
      ['authenticated', user(ids.admin), INSUFFICIENT_PRIVILEGE],
      ['service_role', service, 'none'],
    ])('%s: error code %s', async (_name, actor, code) => {
      expect(
        await errorCode(queryAs(db, actor, `select public.grocery_sync_pull_v2($1)`, [hashes.a])),
      ).toBe(code);
    });

    it('works for service_role, which has no table rights', async () => {
      const id = await addLine(1);
      const result = await queryAs(db, service, `select public.grocery_sync_pull_v2($1) as r`, [
        hashes.a,
      ]);
      expect((result.rows[0] as { r: PullResult }).r.items.map((i) => i.id)).toEqual([id]);
    });

    it('keeps the internal notes helper away from the API roles', async () => {
      for (const actor of [anon, user(ids.admin), service]) {
        expect(
          await errorCode(queryAs(db, actor, `select public.grocery_format_notes(array['x'])`)),
        ).toBe(INSUFFICIENT_PRIVILEGE);
      }
    });
  });
});

// ---------------------------------------------------------------------
// Push (#125)
// ---------------------------------------------------------------------

const INVALID_PARAMETER = '22023';
const GROCERIES = 'Groceries';
const OTHER_LIST = 'Corner shop';
// 09:30 at -08:00 is 17:30 UTC. T2 is a day later than T1.
const T1 = '2026-11-14T09:30:00-08:00';
const T1_UTC = '2026-11-14T17:30:00Z';
const T2 = '2026-11-15T10:00:00Z';

interface PushItem {
  line: string;
  title: string;
  completed?: boolean | null;
  completedAt?: string | null;
}
interface PushCall {
  hash: string;
  list: string;
  items: PushItem[];
  delivered?: string[];
}
interface PushResult {
  list: string;
  listChanged: boolean;
  seen: number;
  delivered: number;
  bought: number;
  removed: number;
  unknown: number;
  open: number;
}
type PushCounts = Omit<PushResult, 'list' | 'listChanged'>;

/** A line after the push: claimed is claimed_at set, moved is status_at set by the push. */
interface LineAfter {
  status: string;
  list: string | null;
  device: string | null;
  claimed: boolean;
  title: string | null;
  moved: boolean;
}
/** A purchase: at is the UTC time, or 'now' for an observed time set by the push. */
interface PurchaseAfter {
  line: number;
  source: 'reminders' | 'observed';
  at: string;
  device: string;
}

async function push(call: PushCall): Promise<PushResult> {
  const result = await db.query<{ r: PushResult }>(
    `select public.grocery_sync_push_v2($1, $2, $3::jsonb, $4::jsonb) as r`,
    [call.hash, call.list, JSON.stringify(call.items), JSON.stringify(call.delivered ?? [])],
  );
  return result.rows[0]!.r;
}

/** Calls the push with raw values, for input checks. JSON is passed as text. */
function pushRaw(
  hash: string,
  list: string | null,
  items: string | null,
  delivered: string | null,
): Promise<unknown> {
  return db.query(`select public.grocery_sync_push_v2($1, $2, $3::jsonb, $4::jsonb)`, [
    hash,
    list,
    items,
    delivered,
  ]);
}

/** Acknowledge only: p_items is null. `delivered` null is sent as SQL null. */
async function ack(
  hash: string,
  delivered: string[] | null,
  list: string = GROCERIES,
): Promise<PushResult> {
  const result = await db.query<{ r: PushResult }>(
    `select public.grocery_sync_push_v2($1, $2, null, $3::jsonb) as r`,
    [hash, list, delivered === null ? null : JSON.stringify(delivered)],
  );
  return result.rows[0]!.r;
}

const counts = (r: PushResult): PushCounts => ({
  seen: r.seen,
  delivered: r.delivered,
  bought: r.bought,
  removed: r.removed,
  unknown: r.unknown,
  open: r.open,
});

const openItem = (n: number, title = `Line ${n}`): PushItem => ({ line: lineId(n), title });
const doneItem = (n: number, completedAt?: string, title = `Line ${n}`): PushItem =>
  completedAt === undefined
    ? { line: lineId(n), title, completed: true }
    : { line: lineId(n), title, completed: true, completedAt };
const byA = (items: PushItem[], delivered?: string[], list = GROCERIES): PushCall => ({
  hash: hashes.a,
  list,
  items,
  delivered,
});
const byB = (items: PushItem[], delivered?: string[], list = GROCERIES): PushCall => ({
  hash: hashes.b,
  list,
  items,
  delivered,
});

const none: PushCounts = { seen: 0, delivered: 0, bought: 0, removed: 0, unknown: 0, open: 0 };
const after = (status: string, fields: Partial<Omit<LineAfter, 'status'>> = {}): LineAfter => ({
  status,
  list: null,
  device: null,
  claimed: false,
  title: null,
  moved: false,
  ...fields,
});

async function linesAfter(): Promise<Record<number, LineAfter>> {
  const found = await rows<LineAfter & { id: string }>(
    `select id, status::text as status, list_name as list, claimed_device_id as device,
            claimed_at is not null as claimed, last_seen_title as title,
            now() - status_at < interval '1 minute' as moved
     from public.grocery_queue order by id`,
  );
  return Object.fromEntries(found.map(({ id, ...line }) => [Number(id.slice(-12)), line]));
}

async function purchasesAfter(): Promise<PurchaseAfter[]> {
  return rows<PurchaseAfter>(
    `select right(queue_id::text, 12)::int as line, completed_at_source as source,
            case when completed_at_source = 'observed' and now() - completed_at < interval '1 minute'
                 then 'now'
                 else to_char(completed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') end as at,
            device_id as device
     from public.grocery_purchases order by queue_id`,
  );
}

/**
 * Everything a repeated push must leave alone: every line column but
 * last_seen_at, every purchase column, and the device columns but the times.
 */
async function pushState(): Promise<unknown> {
  return {
    lines: await rows(
      `select to_jsonb(q) - 'last_seen_at' as q from public.grocery_queue as q order by q.id`,
    ),
    purchases: await rows(
      `select to_jsonb(p) as p from public.grocery_purchases as p order by p.id`,
    ),
    devices: await rows(
      `select to_jsonb(d) - array['last_used_at', 'last_push_at', 'reported_list_name_at',
                                  'updated_at'] as d
       from public.grocery_devices as d order by d.id`,
    ),
  };
}

interface Scenario {
  name: string;
  lines: Array<{ n: number } & Parameters<typeof addLine>[1]>;
  /** Pushes that set the scene. status_at is backdated after them. */
  before?: PushCall[];
  push: PushCall;
  result: PushCounts;
  after: Record<number, LineAfter>;
  purchases: PurchaseAfter[];
}

const A = ids.deviceA;
const B = ids.deviceB;

const scenarios: Scenario[] = [
  {
    name: 'first sighting open: a claimed line goes on the list',
    lines: [{ n: 1, status: 'claimed', device: A }],
    push: byA([openItem(1, 'Onions · 3')]),
    result: { ...none, seen: 1, delivered: 1, open: 1 },
    after: {
      1: after('on_list', {
        list: GROCERIES,
        device: A,
        claimed: true,
        title: 'Onions · 3',
        moved: true,
      }),
    },
    purchases: [],
  },
  {
    name: 'first sighting open: a pending line goes on the list',
    lines: [{ n: 1 }],
    push: byA([openItem(1)]),
    result: { ...none, seen: 1, delivered: 1, open: 1 },
    after: { 1: after('on_list', { list: GROCERIES, title: 'Line 1', moved: true }) },
    purchases: [],
  },
  {
    name: 'completed with date',
    lines: [{ n: 1, status: 'on_list', listName: GROCERIES }],
    push: byA([doneItem(1, T1)]),
    result: { ...none, seen: 1, bought: 1 },
    after: { 1: after('bought', { list: GROCERIES, title: 'Line 1', moved: true }) },
    purchases: [{ line: 1, source: 'reminders', at: T1_UTC, device: A }],
  },
  {
    name: 'completed without date: observed now',
    lines: [{ n: 1, status: 'on_list', listName: GROCERIES }],
    push: byA([doneItem(1)]),
    result: { ...none, seen: 1, bought: 1 },
    after: { 1: after('bought', { list: GROCERIES, title: 'Line 1', moved: true }) },
    purchases: [{ line: 1, source: 'observed', at: 'now', device: A }],
  },
  {
    name: 'completedAt without completed counts as completed',
    lines: [{ n: 1, status: 'on_list', listName: GROCERIES }],
    push: byA([{ line: lineId(1), title: 'Line 1', completedAt: T2 }]),
    result: { ...none, seen: 1, bought: 1 },
    after: { 1: after('bought', { list: GROCERIES, title: 'Line 1', moved: true }) },
    purchases: [{ line: 1, source: 'reminders', at: T2, device: A }],
  },
  {
    name: 'the same line completed on two devices: one purchase',
    lines: [{ n: 1, status: 'on_list', listName: GROCERIES }],
    before: [byA([doneItem(1, T1)])],
    push: byB([doneItem(1, T2)]),
    result: { ...none, seen: 1 },
    after: { 1: after('bought', { list: GROCERIES, title: 'Line 1' }) },
    purchases: [{ line: 1, source: 'reminders', at: T1_UTC, device: A }],
  },
  {
    name: 'reopened after bought: back on the list, purchase kept',
    lines: [{ n: 1, status: 'on_list', listName: GROCERIES }],
    before: [byA([doneItem(1, T1)])],
    push: byA([openItem(1)]),
    result: { ...none, seen: 1, open: 1 },
    after: { 1: after('on_list', { list: GROCERIES, title: 'Line 1', moved: true }) },
    purchases: [{ line: 1, source: 'reminders', at: T1_UTC, device: A }],
  },
  {
    name: 'completed again after a reopen: still one purchase',
    lines: [{ n: 1, status: 'on_list', listName: GROCERIES }],
    before: [byA([doneItem(1, T1)]), byA([openItem(1)])],
    push: byA([doneItem(1, T2)]),
    result: { ...none, seen: 1 },
    after: { 1: after('bought', { list: GROCERIES, title: 'Line 1', moved: true }) },
    purchases: [{ line: 1, source: 'reminders', at: T1_UTC, device: A }],
  },
  {
    name: 'absent from the same list: removed',
    lines: [
      { n: 1, status: 'on_list', listName: GROCERIES },
      { n: 2, status: 'on_list', listName: GROCERIES },
    ],
    push: byA([openItem(2)]),
    result: { ...none, seen: 1, removed: 1, open: 1 },
    after: {
      1: after('removed', { list: GROCERIES, moved: true }),
      2: after('on_list', { list: GROCERIES, title: 'Line 2' }),
    },
    purchases: [],
  },
  {
    name: 'absent but pushed from another list: unchanged',
    lines: [{ n: 1, status: 'on_list', listName: GROCERIES }],
    push: byA([], [], OTHER_LIST),
    result: none,
    after: { 1: after('on_list', { list: GROCERIES }) },
    purchases: [],
  },
  {
    name: 'a removed line seen again goes back on the list',
    lines: [{ n: 1, status: 'removed', listName: GROCERIES }],
    push: byA([openItem(1)]),
    result: { ...none, seen: 1, open: 1 },
    after: { 1: after('on_list', { list: GROCERIES, title: 'Line 1', moved: true }) },
    purchases: [],
  },
  {
    name: 'an absent bought line stays bought',
    lines: [{ n: 1, status: 'bought', listName: GROCERIES }],
    push: byA([]),
    result: none,
    after: { 1: after('bought', { list: GROCERIES }) },
    purchases: [],
  },
  {
    name: 'unknown line ids: not found, and not a uuid',
    lines: [{ n: 1, status: 'on_list', listName: GROCERIES }],
    push: byA([
      openItem(1),
      { line: lineId(99), title: 'Copied by hand' },
      { line: 'not-a-line', title: 'Odd' },
    ]),
    result: { ...none, seen: 1, unknown: 2, open: 1 },
    after: { 1: after('on_list', { list: GROCERIES, title: 'Line 1' }) },
    purchases: [],
  },
  {
    name: 'delivered ack without the item',
    lines: [{ n: 1, status: 'claimed', device: A }],
    push: byA([], [lineId(1)]),
    result: { ...none, delivered: 1, open: 1 },
    after: { 1: after('on_list', { list: GROCERIES, device: A, claimed: true, moved: true }) },
    purchases: [],
  },
  {
    name: 'delivered ack when another device holds the claim',
    lines: [{ n: 1, status: 'claimed', device: B }],
    push: byA([], [lineId(1)]),
    result: { ...none, delivered: 1, open: 1 },
    after: { 1: after('on_list', { list: GROCERIES, device: B, claimed: true, moved: true }) },
    purchases: [],
  },
  {
    name: "stuck claim back to pending; another device's claim kept",
    lines: [
      { n: 1, status: 'claimed', device: A },
      { n: 2, status: 'claimed', device: B },
      { n: 3, status: 'claimed', device: A },
    ],
    push: byA([openItem(3)]),
    result: { ...none, seen: 1, delivered: 1, open: 1 },
    after: {
      1: after('pending', { moved: true }),
      2: after('claimed', { device: B, claimed: true }),
      3: after('on_list', {
        list: GROCERIES,
        device: A,
        claimed: true,
        title: 'Line 3',
        moved: true,
      }),
    },
    purchases: [],
  },
  {
    name: 'status_at unchanged when the status does not change',
    lines: [{ n: 1, status: 'on_list', listName: GROCERIES, title: 'Onions' }],
    push: byA([openItem(1, 'Onions · 4')]),
    result: { ...none, seen: 1, open: 1 },
    after: { 1: after('on_list', { list: GROCERIES, title: 'Onions · 4' }) },
    purchases: [],
  },
  {
    name: 'two items for one line: open wins',
    lines: [{ n: 1, status: 'on_list', listName: GROCERIES }],
    push: byA([doneItem(1, T1), openItem(1)]),
    result: { ...none, seen: 1, open: 1 },
    after: { 1: after('on_list', { list: GROCERIES, title: 'Line 1' }) },
    purchases: [],
  },
  {
    name: 'two completed items for one line: the latest date',
    lines: [{ n: 1, status: 'on_list', listName: GROCERIES }],
    push: byA([doneItem(1, T1), doneItem(1, T2), doneItem(1)]),
    result: { ...none, seen: 1, bought: 1 },
    after: { 1: after('bought', { list: GROCERIES, title: 'Line 1', moved: true }) },
    purchases: [{ line: 1, source: 'reminders', at: T2, device: A }],
  },
  {
    name: 'delivered wins over removal: an on_list line on this list stays',
    lines: [{ n: 1, status: 'on_list', listName: GROCERIES }],
    push: byA([], [lineId(1)]),
    result: { ...none, open: 1 },
    after: { 1: after('on_list', { list: GROCERIES }) },
    purchases: [],
  },
  {
    name: 'completed item on a pending line: bought, one purchase',
    lines: [{ n: 1 }],
    push: byA([doneItem(1, T1)]),
    result: { ...none, seen: 1, bought: 1 },
    after: { 1: after('bought', { list: GROCERIES, title: 'Line 1', moved: true }) },
    purchases: [{ line: 1, source: 'reminders', at: T1_UTC, device: A }],
  },
  {
    name: 'completed item on a claimed line: bought, claim kept',
    lines: [{ n: 1, status: 'claimed', device: B }],
    push: byA([doneItem(1, T1)]),
    result: { ...none, seen: 1, bought: 1 },
    after: {
      1: after('bought', {
        list: GROCERIES,
        device: B,
        claimed: true,
        title: 'Line 1',
        moved: true,
      }),
    },
    purchases: [{ line: 1, source: 'reminders', at: T1_UTC, device: A }],
  },
  {
    name: 'completed item on a removed line: bought, one purchase',
    lines: [{ n: 1, status: 'removed', listName: GROCERIES }],
    push: byA([doneItem(1, T1)]),
    result: { ...none, seen: 1, bought: 1 },
    after: { 1: after('bought', { list: GROCERIES, title: 'Line 1', moved: true }) },
    purchases: [{ line: 1, source: 'reminders', at: T1_UTC, device: A }],
  },
  {
    name: 'a completed item that is also delivered: bought',
    lines: [{ n: 1, status: 'claimed', device: A }],
    push: byA([doneItem(1, T1)], [lineId(1)]),
    result: { ...none, seen: 1, bought: 1 },
    after: {
      1: after('bought', {
        list: GROCERIES,
        device: A,
        claimed: true,
        title: 'Line 1',
        moved: true,
      }),
    },
    purchases: [{ line: 1, source: 'reminders', at: T1_UTC, device: A }],
  },
  {
    name: 'a blank title counts as no title: the first sighting stores none',
    lines: [{ n: 1 }],
    push: byA([{ line: lineId(1), title: '   ' }]),
    result: { ...none, seen: 1, delivered: 1, open: 1 },
    after: { 1: after('on_list', { list: GROCERIES, moved: true }) },
    purchases: [],
  },
  {
    name: 'a blank title keeps the last seen title',
    lines: [{ n: 1 }],
    before: [byA([openItem(1, 'Onions · 3')])],
    push: byA([{ line: lineId(1), title: '' }]),
    result: { ...none, seen: 1, open: 1 },
    after: { 1: after('on_list', { list: GROCERIES, title: 'Onions · 3' }) },
    purchases: [],
  },
  {
    name: 'a blank title on a completed item still buys, with the line title',
    lines: [{ n: 1, status: 'on_list', listName: GROCERIES, title: 'Onions' }],
    push: byA([{ line: lineId(1), title: ' ', completed: true, completedAt: T1 }]),
    result: { ...none, seen: 1, bought: 1 },
    after: { 1: after('bought', { list: GROCERIES, moved: true }) },
    purchases: [{ line: 1, source: 'reminders', at: T1_UTC, device: A }],
  },
  {
    name: 'a long title is kept, cut to 200 characters',
    lines: [{ n: 1, status: 'claimed', device: A }],
    push: byA([openItem(1, 'x'.repeat(403))]),
    result: { ...none, seen: 1, delivered: 1, open: 1 },
    after: {
      1: after('on_list', {
        list: GROCERIES,
        device: A,
        claimed: true,
        title: 'x'.repeat(200),
        moved: true,
      }),
    },
    purchases: [],
  },
];

describe('push', () => {
  describe('scenarios', () => {
    it.each(scenarios)('$name; a repeat changes nothing', async (s) => {
      for (const { n, ...fields } of s.lines) await addLine(n, fields);
      for (const call of s.before ?? []) await push(call);
      // Backdate every status time, so a fresh one was set by the push under test.
      await db.exec(`update public.grocery_queue set status_at = now() - interval '1 day'`);

      expect(counts(await push(s.push))).toEqual(s.result);
      expect(await linesAfter()).toEqual(s.after);
      expect(await purchasesAfter()).toEqual(s.purchases);

      const first = await pushState();
      expect(counts(await push(s.push))).toEqual({
        ...s.result,
        delivered: 0,
        bought: 0,
        removed: 0,
      });
      expect(await pushState()).toEqual(first);
    });
  });

  describe('acknowledge only (p_items null)', () => {
    interface AckCase {
      name: string;
      lines: Array<{ n: number } & Parameters<typeof addLine>[1]>;
      hash: string;
      delivered: number[];
      result: PushCounts;
      after: Record<number, LineAfter>;
    }
    const unchanged = (status: string, list: string | null = null): LineAfter =>
      after(status, { list });

    it.each<AckCase>([
      {
        name: 'a claimed line, on this device, goes on the list',
        lines: [{ n: 1, status: 'claimed', device: A }],
        hash: hashes.a,
        delivered: [1],
        result: { ...none, delivered: 1, open: 1 },
        after: { 1: after('on_list', { list: GROCERIES, device: A, claimed: true, moved: true }) },
      },
      {
        name: 'a line claimed by another device goes on the list',
        lines: [{ n: 1, status: 'claimed', device: B }],
        hash: hashes.a,
        delivered: [1],
        result: { ...none, delivered: 1, open: 1 },
        after: { 1: after('on_list', { list: GROCERIES, device: B, claimed: true, moved: true }) },
      },
      {
        name: 'a pending line goes on the list',
        lines: [{ n: 1 }],
        hash: hashes.a,
        delivered: [1],
        result: { ...none, delivered: 1, open: 1 },
        after: { 1: after('on_list', { list: GROCERIES, moved: true }) },
      },
      {
        name: 'an on_list line on the same list is neither removed nor touched',
        lines: [{ n: 1, status: 'on_list', listName: GROCERIES }, { n: 2 }],
        hash: hashes.a,
        delivered: [2],
        result: { ...none, delivered: 1, open: 2 },
        after: {
          1: unchanged('on_list', GROCERIES),
          2: after('on_list', { list: GROCERIES, moved: true }),
        },
      },
      {
        name: 'an on_list line delivered again stays as it was, on its own list',
        lines: [{ n: 1, status: 'on_list', listName: OTHER_LIST }],
        hash: hashes.a,
        delivered: [1],
        result: none,
        after: { 1: unchanged('on_list', OTHER_LIST) },
      },
      {
        name: 'bought and removed lines do not change',
        lines: [
          { n: 1, status: 'bought', listName: GROCERIES },
          { n: 2, status: 'removed', listName: GROCERIES },
        ],
        hash: hashes.a,
        delivered: [1, 2],
        result: none,
        after: { 1: unchanged('bought', GROCERIES), 2: unchanged('removed', GROCERIES) },
      },
      {
        name: 'an on_list line on this list that is delivered stays on_list',
        lines: [{ n: 1, status: 'on_list', listName: GROCERIES }],
        hash: hashes.a,
        delivered: [1],
        result: { ...none, open: 1 },
        after: { 1: unchanged('on_list', GROCERIES) },
      },
      {
        name: 'a claimed line that is not delivered stays claimed',
        lines: [{ n: 1, status: 'claimed', device: A }],
        hash: hashes.a,
        delivered: [],
        result: none,
        after: { 1: after('claimed', { device: A, claimed: true }) },
      },
    ])('$name', async (c) => {
      for (const { n, ...fields } of c.lines) await addLine(n, fields);
      await db.exec(`update public.grocery_queue set status_at = now() - interval '1 day'`);

      const result = await ack(
        c.hash,
        c.delivered.map((n) => lineId(n)),
      );
      expect(counts(result)).toEqual(c.result);
      expect(await linesAfter()).toEqual(c.after);
      expect(await purchasesAfter()).toEqual([]);
    });

    it.each<[string, string[] | null]>([
      ['null', null],
      ['empty', []],
      ['ids that are not uuids or not found', ['x', lineId(99)]],
    ])('changes no line when p_delivered is %s', async (_name, delivered) => {
      await addLine(1, { status: 'claimed', device: A });
      await addLine(2);
      await addLine(3, { status: 'on_list', listName: GROCERIES });
      const state = {
        lines: ((await pushState()) as { lines: unknown }).lines,
        purchases: await purchasesAfter(),
      };

      const result = await ack(hashes.a, delivered);
      expect(counts(result)).toEqual({ ...none, open: 1 });
      expect(result).toMatchObject({ list: GROCERIES, listChanged: false });
      expect({
        lines: ((await pushState()) as { lines: unknown }).lines,
        purchases: await purchasesAfter(),
      }).toEqual(state);
    });

    it('sets no last_seen_at or last_seen_title and writes no purchase or bought', async () => {
      await addLine(1, { status: 'claimed', device: A });
      await addLine(2, { status: 'on_list', listName: GROCERIES });
      await ack(hashes.a, [lineId(1)]);
      expect(
        await rows(`select last_seen_at, last_seen_title from public.grocery_queue order by id`),
      ).toEqual([
        { last_seen_at: null, last_seen_title: null },
        { last_seen_at: null, last_seen_title: null },
      ]);
      expect(await rows(`select 1 from public.grocery_purchases`)).toEqual([]);
      expect(await rows(`select 1 from public.grocery_queue where status = 'bought'`)).toEqual([]);
    });

    it('still moves the device times and reports the list', async () => {
      await ack(hashes.a, null, OTHER_LIST);
      expect(
        await rows(
          `select reported_list_name, last_used_at is not null as used,
                  last_push_at is not null as pushed
           from public.grocery_devices where id = $1`,
          [A],
        ),
      ).toEqual([{ reported_list_name: OTHER_LIST, used: true, pushed: true }]);
    });

    it('still needs a list name, and a null is not the same as a JSON null', async () => {
      await addLine(1);
      await db.exec(`update public.grocery_queue set status_at = now() - interval '1 day'`);
      expect(await errorCode(pushRaw(hashes.a, null, null, '[]'))).toBe(INVALID_PARAMETER);
      expect(await errorCode(pushRaw(hashes.a, '  ', null, '[]'))).toBe(INVALID_PARAMETER);
      expect(await errorCode(pushRaw(hashes.a, GROCERIES, 'null', '[]'))).toBe(INVALID_PARAMETER);
      expect(await errorCode(pushRaw(hashes.a, GROCERIES, null, '{}'))).toBe(INVALID_PARAMETER);
      expect(await errorCode(pushRaw(hashes.unknown, GROCERIES, null, '[]'))).toBe(
        INVALID_AUTHORIZATION,
      );
      expect((await linesAfter())[1]).toEqual(after('pending'));
    });

    it('runs ack-only when PostgREST passes a JSON null for p_items', async () => {
      await addLine(1, { status: 'claimed', device: A });
      await addLine(2, { status: 'on_list', listName: GROCERIES });
      const body = JSON.stringify({
        p_token_hash: hashes.a,
        p_list: GROCERIES,
        p_items: null,
        p_delivered: [lineId(1)],
      });
      const result = await db.query<{ r: PushResult }>(
        `select public.grocery_sync_push_v2(a.p_token_hash, a.p_list, a.p_items, a.p_delivered) as r
         from json_to_record($1::json)
           as a(p_token_hash text, p_list text, p_items jsonb, p_delivered jsonb)`,
        [body],
      );
      expect(counts(result.rows[0]!.r)).toEqual({ ...none, delivered: 1, open: 2 });
      expect((await linesAfter())[2]).toMatchObject({ status: 'on_list' });
    });

    it('is not used for an empty list: [] is a snapshot and removes', async () => {
      await addLine(1, { status: 'on_list', listName: GROCERIES });
      expect(counts(await push(byA([])))).toEqual({ ...none, removed: 1 });
    });
  });

  it('does not release a claimed line that has no device', async () => {
    await addLine(1, { status: 'claimed', device: A });
    await db.query(`update public.grocery_queue set claimed_device_id = null`);
    expect(counts(await push(byA([])))).toEqual(none);
    expect(await rows(`select status::text as status from public.grocery_queue`)).toEqual([
      { status: 'claimed' },
    ]);
  });

  it('cuts a purchase time in the future to now', async () => {
    await addLine(1, { status: 'on_list', listName: GROCERIES });
    await addLine(2, { status: 'on_list', listName: GROCERIES });
    await push(byA([doneItem(1, '2999-01-01T00:00:00Z'), doneItem(2, T1)]));
    expect(
      await rows(
        `select right(queue_id::text, 1) as n, completed_at <= now() as ok,
                completed_at_source as source
         from public.grocery_purchases order by queue_id`,
      ),
    ).toEqual([
      { n: '1', ok: true, source: 'reminders' },
      { n: '2', ok: true, source: 'reminders' },
    ]);
    expect(
      await rows(
        `select 1 from public.grocery_purchases where completed_at > now() - interval '1 minute' and queue_id = $1`,
        [lineId(1)],
      ),
    ).toHaveLength(1);
  });

  it('returns exactly the fields of the push response that the database owns', async () => {
    expect(Object.keys(await push(byA([]))).sort()).toEqual([
      'bought',
      'delivered',
      'list',
      'listChanged',
      'open',
      'removed',
      'seen',
      'unknown',
    ]);
  });

  describe('purchases', () => {
    it("records the line's catalog ingredient and title, and the key q:<line id>", async () => {
      const catalogId = '95000000-0000-4000-8000-000000000125';
      await db.query(
        `insert into public.canonical_ingredients (id, name) values ($1, 'push test ingredient')
         on conflict (id) do nothing`,
        [catalogId],
      );
      await addLine(1, { status: 'on_list', listName: GROCERIES, title: 'Onions' });
      await db.query(`update public.grocery_queue set canonical_ingredient_id = $1 where id = $2`, [
        catalogId,
        lineId(1),
      ]);
      await push(byA([doneItem(1, T1, 'Onions · 3')]));
      expect(
        await rows(
          `select queue_id, canonical_ingredient_id, item_key, title, completed_at_source, device_id
           from public.grocery_purchases`,
        ),
      ).toEqual([
        {
          queue_id: lineId(1),
          canonical_ingredient_id: catalogId,
          item_key: `q:${lineId(1)}`,
          title: 'Onions',
          completed_at_source: 'reminders',
          device_id: A,
        },
      ]);
    });
  });

  describe('device', () => {
    it('stores the reported list name and the times, and sets the expected name once', async () => {
      expect(await push(byA([]))).toMatchObject({ list: GROCERIES, listChanged: false });
      const deviceRow = `select list_name, reported_list_name,
                                now() - reported_list_name_at < interval '1 minute' as reported_now,
                                now() - last_used_at < interval '1 minute' as used_now,
                                now() - last_push_at < interval '1 minute' as pushed_now,
                                last_pull_at
                         from public.grocery_devices where id = $1`;
      const expected = {
        list_name: GROCERIES,
        reported_list_name: GROCERIES,
        reported_now: true,
        used_now: true,
        pushed_now: true,
        last_pull_at: null,
      };
      expect(await rows(deviceRow, [A])).toEqual([expected]);

      expect(await push(byA([], [], OTHER_LIST))).toMatchObject({
        list: GROCERIES,
        listChanged: true,
      });
      expect(await rows(deviceRow, [A])).toEqual([{ ...expected, reported_list_name: OTHER_LIST }]);
    });

    it('keeps an expected name that a member set', async () => {
      await db.query(`update public.grocery_devices set list_name = 'Shop' where id = $1`, [A]);
      expect(await push(byA([]))).toMatchObject({ list: 'Shop', listChanged: true });
      expect(
        await rows(
          `select list_name, reported_list_name from public.grocery_devices where id = $1`,
          [A],
        ),
      ).toEqual([{ list_name: 'Shop', reported_list_name: GROCERIES }]);
    });

    it.each([
      ['a recipes device', hashes.recipes],
      ['a deleted device', hashes.revoked],
      ['an unknown token', hashes.unknown],
      ['a malformed hash', 'not-a-hash'],
    ])('refuses %s and writes nothing', async (_name, hash) => {
      await addLine(1, { status: 'claimed', device: A });
      await addLine(2, { status: 'on_list', listName: GROCERIES });
      const before = await rows(
        `select to_jsonb(d) as d from public.grocery_devices as d order by d.id`,
      );
      const lines = await rows(`select to_jsonb(q) as q from public.grocery_queue as q`);
      const call = { hash, list: GROCERIES, items: [doneItem(1, T1)], delivered: [lineId(1)] };
      expect(await errorCode(push(call))).toBe(INVALID_AUTHORIZATION);
      expect(await rows(`select to_jsonb(q) as q from public.grocery_queue as q`)).toEqual(lines);
      expect(await rows(`select 1 from public.grocery_purchases`)).toEqual([]);
      expect(
        await rows(`select to_jsonb(d) as d from public.grocery_devices as d order by d.id`),
      ).toEqual(before);
    });
  });

  describe('input', () => {
    const item = (fields: Record<string, unknown>): string =>
      JSON.stringify([{ line: lineId(1), title: 'Line 1', ...fields }]);
    const many = (n: number, value: unknown): string =>
      JSON.stringify(Array.from({ length: n }, () => value));

    it.each<[string, string | null, string | null, string | null]>([
      ['no list name', null, '[]', '[]'],
      ['a blank list name', '  ', '[]', '[]'],
      ['a list name over 100 characters', 'x'.repeat(101), '[]', '[]'],
      ['items that are a JSON null', GROCERIES, 'null', '[]'],
      ['items that are not a list', GROCERIES, '{}', '[]'],
      ['more than 500 items', GROCERIES, many(501, { line: lineId(1), title: 'x' }), '[]'],
      ['an item that is not an object', GROCERIES, '[1]', '[]'],
      ['a line id that is not text', GROCERIES, item({ line: 5 }), '[]'],
      ['no line id', GROCERIES, JSON.stringify([{ title: 'x' }]), '[]'],
      ['no title', GROCERIES, JSON.stringify([{ line: lineId(1) }]), '[]'],
      ['a missing title', GROCERIES, JSON.stringify([{ line: lineId(1), title: null }]), '[]'],
      ['a title that is not text', GROCERIES, item({ title: 5 }), '[]'],
      ['completed that is not a boolean', GROCERIES, item({ completed: 'Yes' }), '[]'],
      ['completedAt that is not text', GROCERIES, item({ completedAt: 5 }), '[]'],
      ['completedAt with no zone', GROCERIES, item({ completedAt: '2026-11-14T09:30:00' }), '[]'],
      ['completedAt that is not a date', GROCERIES, item({ completedAt: 'yesterday' }), '[]'],
      ['completedAt out of range', GROCERIES, item({ completedAt: '2026-02-30T09:30:00Z' }), '[]'],
      [
        'completedAt with a zone out of range',
        GROCERIES,
        item({ completedAt: '2026-11-14T09:30:00+99:00' }),
        '[]',
      ],
      ['delivered that is not a list', GROCERIES, '[]', '{}'],
      ['more than 100 delivered ids', GROCERIES, '[]', many(101, lineId(1))],
      ['a delivered id that is not text', GROCERIES, '[]', '[5]'],
    ])('refuses %s with 22023 and writes nothing', async (_name, list, items, delivered) => {
      await addLine(1, { status: 'claimed', device: A });
      const lines = await rows(`select to_jsonb(q) as q from public.grocery_queue as q`);
      expect(await errorCode(pushRaw(hashes.a, list, items, delivered))).toBe(INVALID_PARAMETER);
      expect(await rows(`select to_jsonb(q) as q from public.grocery_queue as q`)).toEqual(lines);
      expect(
        await rows(
          `select last_used_at, reported_list_name from public.grocery_devices where id = $1`,
          [A],
        ),
      ).toEqual([{ last_used_at: null, reported_list_name: null }]);
    });

    it.each<[string, string, string | null, Partial<PushCounts>]>([
      ['delivered as null', '[]', null, { delivered: 0 }],
      ['delivered ids that are not uuids or not found', '[]', '["x", "' + lineId(99) + '"]', {}],
      ['a line id in capitals', item({ line: lineId(1).toUpperCase() }), '[]', { seen: 1 }],
      [
        'completed false with a date counts as open',
        item({ completed: false, completedAt: T1 }),
        '[]',
        { seen: 1, open: 1 },
      ],
      ['500 items', many(500, { line: lineId(1), title: 'x' }), '[]', { seen: 1, open: 1 }],
    ])('accepts %s', async (_name, items, delivered, expected) => {
      await addLine(1, { status: 'on_list', listName: GROCERIES });
      const result = await db.query<{ r: PushResult }>(
        `select public.grocery_sync_push_v2($1, $2, $3::jsonb, $4::jsonb) as r`,
        [hashes.a, GROCERIES, items, delivered],
      );
      expect(counts(result.rows[0]!.r)).toMatchObject(expected);
    });
  });

  describe('locks', () => {
    it('holds its own advisory lock and the send lock during the call', async () => {
      const held = await asActor(db, service, async (tx) => {
        await tx.query(`select public.grocery_sync_push_v2($1, $2, '[]'::jsonb, '[]'::jsonb)`, [
          hashes.a,
          GROCERIES,
        ]);
        const count = async (name: string | null) =>
          (
            await tx.query<{ n: number }>(
              `select count(*)::int as n from pg_locks
               where locktype = 'advisory' and granted and pid = pg_backend_pid()
                 and ($1::text is null
                      or ((classid::bigint << 32) | objid::bigint) = hashtextextended($1, 0))`,
              [name],
            )
          ).rows[0]!.n;
        return {
          push: await count('public.grocery_sync_push_v2'),
          send: await count('public.grocery_queue_send'),
          all: await count(null),
        };
      });
      expect(held).toEqual({ push: 1, send: 1, all: 2 });
    });
  });

  describe('grants', () => {
    it.each<[string, string, Actor]>([
      ['anon', INSUFFICIENT_PRIVILEGE, anon],
      ['authenticated', INSUFFICIENT_PRIVILEGE, user(ids.admin)],
      ['service_role', 'none', service],
    ])('%s: error code %s', async (_name, code, actor) => {
      expect(
        await errorCode(
          queryAs(db, actor, `select public.grocery_sync_push_v2($1, $2, '[]', '[]')`, [
            hashes.a,
            GROCERIES,
          ]),
        ),
      ).toBe(code);
    });

    it('works for service_role, which has no table rights', async () => {
      await addLine(1, { status: 'claimed', device: A });
      const result = await queryAs<{ r: PushResult }>(
        db,
        service,
        `select public.grocery_sync_push_v2($1, $2, $3::jsonb, '[]') as r`,
        [hashes.a, GROCERIES, JSON.stringify([doneItem(1, T1)])],
      );
      expect(counts(result.rows[0]!.r)).toEqual({ ...none, seen: 1, bought: 1 });
    });

    it('is security definer with an empty search_path', async () => {
      expect(
        await rows(
          `select prosecdef as definer, proconfig as config from pg_proc
           where oid = 'public.grocery_sync_push_v2(text, text, jsonb, jsonb)'::regprocedure`,
        ),
      ).toEqual([{ definer: true, config: ['search_path=""'] }]);
    });
  });
});
