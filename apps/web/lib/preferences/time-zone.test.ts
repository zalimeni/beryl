import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import type { MemberRole } from '../auth/access';
import type { Database } from '../supabase/database.types';
import {
  fillEmptyTimeZone,
  mayFillTimeZone,
  roleMayFillTimeZone,
  sourceAfterSave,
  validBrowserTimeZone,
} from './time-zone';

describe('validBrowserTimeZone', () => {
  it.each([
    ['America/New_York', 'America/New_York'],
    ['Europe/London', 'Europe/London'],
    ['UTC', 'UTC'],
    ['  Pacific/Auckland ', 'Pacific/Auckland'],
    ['america/new_york', 'America/New_York'],
    ['Asia/Kolkata', 'Asia/Calcutta'],
    ['Mars/Olympus_Mons', null],
    ['', null],
    ['   ', null],
    ['+05:00', null],
    ['EST5EDT; drop table members', null],
    ['x'.repeat(65), null],
    [null, null],
    [undefined, null],
    [42, null],
    [{ toString: () => 'UTC' }, null],
  ])('%j gives %j', (input, expected) => {
    expect(validBrowserTimeZone(input)).toBe(expected);
  });
});

describe('mayFillTimeZone', () => {
  it.each([
    [{ timezone: null, timezone_source: null }, true],
    [{ timezone: 'Europe/London', timezone_source: null }, false],
    [{ timezone: 'Europe/London', timezone_source: 'browser' }, false],
    [{ timezone: 'Europe/London', timezone_source: 'household' }, false],
    // Cleared on purpose: the household chose UTC.
    [{ timezone: null, timezone_source: 'household' }, false],
  ])('%j gives %s', (current, expected) => {
    expect(mayFillTimeZone(current)).toBe(expected);
  });
});

describe('roleMayFillTimeZone', () => {
  it.each([
    ['admin', true],
    ['editor', true],
    [null, false],
    [undefined, false],
    ['guest' as never, false],
  ])('%s gives %s', (role, expected) => {
    expect(roleMayFillTimeZone(role as MemberRole | null | undefined)).toBe(expected);
  });
});

describe('sourceAfterSave', () => {
  it.each([
    [{ timezone: null, timezone_source: null }, null, 'household'],
    [{ timezone: null, timezone_source: 'household' }, null, 'household'],
    [{ timezone: 'Europe/London', timezone_source: 'browser' }, 'Europe/London', 'browser'],
    [{ timezone: 'Europe/London', timezone_source: 'browser' }, 'Asia/Tokyo', 'household'],
    [{ timezone: 'Europe/London', timezone_source: 'browser' }, null, 'household'],
    [{ timezone: null, timezone_source: null }, 'Asia/Tokyo', 'household'],
    [{ timezone: 'Europe/London', timezone_source: null }, 'Europe/London', null],
  ])('%j with %j gives %j', (current, submitted, expected) => {
    expect(sourceAfterSave(current, submitted)).toBe(expected);
  });
});

/** A client whose update chain resolves to `result` and records the filters. */
function fakeClient(result: { data: { id: boolean }[] | null; error: { code: string } | null }) {
  const calls: Array<[string, ...unknown[]]> = [];
  const chain: Record<string, unknown> = {};
  for (const name of ['update', 'eq', 'is'] as const) {
    chain[name] = (...args: unknown[]) => {
      calls.push([name, ...args]);
      return chain;
    };
  }
  chain.select = () => Promise.resolve(result);
  const from = vi.fn(() => chain);
  return { client: { from } as unknown as SupabaseClient<Database>, from, calls };
}

describe('fillEmptyTimeZone', () => {
  it.each([
    ['admin', 'America/New_York', { data: [{ id: true }], error: null }, 'filled'],
    ['editor', 'America/New_York', { data: [{ id: true }], error: null }, 'filled'],
    // The row is not empty, so the conditional update matches nothing.
    ['admin', 'America/New_York', { data: [], error: null }, 'not-empty'],
    ['editor', 'America/New_York', { data: [], error: null }, 'not-empty'],
    ['admin', 'America/New_York', { data: null, error: { code: '42501' } }, 'failed'],
  ] as const)('%s reporting %s with %j gives %s', async (role, zone, result, expected) => {
    const { client } = fakeClient(result as never);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await fillEmptyTimeZone(client, role, zone)).toBe(expected);
  });

  it.each([null, undefined, 'guest' as never])(
    'refuses role %s without touching the database',
    async (role) => {
      const { client, from } = fakeClient({ data: [{ id: true }], error: null });
      expect(await fillEmptyTimeZone(client, role, 'America/New_York')).toBe('forbidden');
      expect(from).not.toHaveBeenCalled();
    },
  );

  it.each(['Mars/Olympus_Mons', '', null, 7])(
    'refuses the name %j without touching the database',
    async (zone) => {
      const { client, from } = fakeClient({ data: [{ id: true }], error: null });
      expect(await fillEmptyTimeZone(client, 'admin', zone)).toBe('invalid');
      expect(from).not.toHaveBeenCalled();
    },
  );

  it('only ever updates a row whose zone and source are both empty', async () => {
    const { client, calls } = fakeClient({ data: [{ id: true }], error: null });
    await fillEmptyTimeZone(client, 'editor', 'Asia/Kolkata');
    expect(calls).toEqual([
      ['update', { timezone: 'Asia/Calcutta', timezone_source: 'browser' }],
      ['eq', 'id', true],
      ['is', 'timezone', null],
      ['is', 'timezone_source', null],
    ]);
  });
});
