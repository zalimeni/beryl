import { formatLineNotes, formatLineTitle } from '@beryl/core';
import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedDb } from './migrated-db';
import { anon, createAuthUser, queryAs, service, user, type Actor } from './rls';

// Tests for the grocery sync v2 functions. The pull (issue #126) is
// here; the push (#125) adds its own describe block.

const INSUFFICIENT_PRIVILEGE = '42501';
const INVALID_AUTHORIZATION = '28000';

// Fixed ids keep the fixtures readable. They are random, not real users.
const ids = {
  admin: '00000000-0000-4000-8000-00000000000a',
  deviceA: '70000000-0000-4000-8000-0000000000a1',
  deviceB: '70000000-0000-4000-8000-0000000000b1',
  capture: '70000000-0000-4000-8000-0000000000c1',
  revoked: '70000000-0000-4000-8000-0000000000d1',
  recipe1: '90000000-0000-4000-8000-000000000001',
  recipe2: '90000000-0000-4000-8000-000000000002',
};

const hashes = {
  a: 'a'.repeat(64),
  b: 'b'.repeat(64),
  capture: 'c'.repeat(64),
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
  } = {},
): Promise<string> {
  const id = lineId(n);
  const status = fields.status ?? 'pending';
  const claimed = status === 'claimed';
  await db.query(
    `insert into public.grocery_queue
       (id, title, status, claimed_device_id, claimed_at, amount_text, url_path, created_at)
     values ($1, $2, $3::public.grocery_line_status, $4,
             case when $5::boolean then now() - make_interval(mins => $6::int) end,
             $7, $8, timestamptz '2026-11-22 09:00:00+00' + make_interval(mins => $9::int))`,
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
    `insert into public.grocery_devices (id, name, token_hash, created_by, purpose, revoked_at)
     values ($1, 'Phone A', $2, $5, 'sync', null),
            ($3, 'Phone B', $4, $5, 'sync', null)`,
    [ids.deviceA, hashes.a, ids.deviceB, hashes.b, ids.admin],
  );
  await db.query(
    `insert into public.grocery_devices (id, name, token_hash, created_by, purpose)
     values ($1, 'Capture', $2, $3, 'capture')`,
    [ids.capture, hashes.capture, ids.admin],
  );
  await db.query(
    `insert into public.grocery_devices (id, name, token_hash, created_by, purpose, revoked_at)
     values ($1, 'Old phone', $2, $3, 'sync', now())`,
    [ids.revoked, hashes.revoked, ids.admin],
  );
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
      ['a capture device', hashes.capture],
      ['a revoked device', hashes.revoked],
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
