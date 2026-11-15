import type { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

const exchangeCodeForSession = vi.fn();

vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined, delete: vi.fn() }),
}));
vi.mock('../../../lib/supabase/server', () => ({
  createClient: async () => ({ auth: { exchangeCodeForSession } }),
}));

const { GET } = await import('./route');

function request(query: string): NextRequest {
  return { nextUrl: new URL(`https://beryl.test/auth/callback?${query}`) } as NextRequest;
}

afterEach(() => {
  vi.unstubAllEnvs();
  exchangeCodeForSession.mockReset();
});

describe('GET /auth/callback', () => {
  it.each([undefined, 'false', '1'])(
    'redirects to /sign-in without exchanging a code when the flag is %j',
    async (value) => {
      if (value !== undefined) vi.stubEnv('NEXT_PUBLIC_AUTH_GOOGLE_ENABLED', value);
      await expect(GET(request('code=abc&next=https://example.com'))).rejects.toThrow(
        'redirect:/sign-in?error=disabled',
      );
      expect(exchangeCodeForSession).not.toHaveBeenCalled();
    },
  );

  it('exchanges the code when the flag is true', async () => {
    vi.stubEnv('NEXT_PUBLIC_AUTH_GOOGLE_ENABLED', 'true');
    exchangeCodeForSession.mockResolvedValue({ error: null });
    await expect(GET(request('code=abc'))).rejects.toThrow('redirect:/');
    expect(exchangeCodeForSession).toHaveBeenCalledWith('abc');
  });
});
