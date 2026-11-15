import { afterEach, describe, expect, it, vi } from 'vitest';

const signInWithOAuth = vi.fn();

vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ set: vi.fn() }),
  headers: async () => new Headers({ origin: 'https://beryl.test', host: 'beryl.test' }),
}));
vi.mock('../../lib/supabase/server', () => ({
  createClient: async () => ({ auth: { signInWithOAuth } }),
}));

const { signInWithGoogle } = await import('./actions');

function form(next: string): FormData {
  const data = new FormData();
  data.set('next', next);
  return data;
}

afterEach(() => {
  vi.unstubAllEnvs();
  signInWithOAuth.mockReset();
  vi.spyOn(console, 'error').mockRestore();
});

describe('signInWithGoogle', () => {
  it.each([undefined, '', 'false', 'TRUE'])(
    'refuses and starts nothing when the flag is %j',
    async (value) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      if (value !== undefined) vi.stubEnv('NEXT_PUBLIC_AUTH_GOOGLE_ENABLED', value);
      await expect(signInWithGoogle(form('/recipes'))).rejects.toThrow(
        'redirect:/sign-in?error=disabled&next=%2Frecipes',
      );
      expect(signInWithOAuth).not.toHaveBeenCalled();
    },
  );

  it('starts Google sign-in when the flag is true', async () => {
    vi.stubEnv('NEXT_PUBLIC_AUTH_GOOGLE_ENABLED', 'true');
    signInWithOAuth.mockResolvedValue({
      data: { url: 'https://accounts.test/start' },
      error: null,
    });
    await expect(signInWithGoogle(form('/'))).rejects.toThrow(
      'redirect:https://accounts.test/start',
    );
    expect(signInWithOAuth).toHaveBeenCalledOnce();
  });
});
