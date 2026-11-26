import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('../supabase/server', () => ({ createClient: async () => ({}) }));

const { describePlanError } = await import('./mutations');

describe('describePlanError', () => {
  it.each([
    ['23505', /already planned/],
    ['23514', /not allowed/],
    ['23503', /not found/],
    ['42501', /permission/],
    ['XX000', /Try again/],
  ])('code %s', (code, expected) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(describePlanError({ code }, 'test')).toMatch(expected);
  });
});
