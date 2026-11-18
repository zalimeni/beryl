import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('../supabase/server', () => ({ createClient: async () => ({}) }));

const { describeCookedError } = await import('./mutations');

describe('describeCookedError', () => {
  it.each([
    ['23505', /already marked cooked/],
    ['23503', /not found/],
    ['42501', /permission/],
    ['XX000', /Try again/],
  ])('code %s', (code, expected) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(describeCookedError({ code }, 'test')).toMatch(expected);
  });
});
