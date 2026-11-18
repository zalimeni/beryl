import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Viewer } from '../../../lib/auth/access';

const getAuthorizationDetails = vi.fn();
const approveAuthorization = vi.fn();
const denyAuthorization = vi.fn();
let viewer: Viewer = { kind: 'signed-out' };

vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));
vi.mock('../../../lib/auth/session', () => ({ getViewer: async () => viewer }));
vi.mock('../../../lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { oauth: { getAuthorizationDetails, approveAuthorization, denyAuthorization } },
  }),
}));

const { decideConsent } = await import('./actions');

const ID = 'auth_id_12345';
const USER = '11111111-1111-4111-8111-111111111111';
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const idle = { status: 'idle' } as const;

function form(decision: string, id: string = ID): FormData {
  const data = new FormData();
  data.set('authorization_id', id);
  data.set('decision', decision);
  return data;
}

function details(overrides: Record<string, unknown> = {}) {
  return {
    data: {
      authorization_id: ID,
      redirect_uri: CALLBACK,
      client: { id: 'c1', name: 'Claude', uri: '', logo_uri: '' },
      user: { id: USER, email: 'person@example.invalid' },
      scope: 'email',
      ...overrides,
    },
    error: null,
  };
}

beforeEach(() => {
  viewer = { kind: 'member', userId: USER, role: 'editor', displayName: null };
  vi.spyOn(console, 'error').mockImplementation(() => {});
  getAuthorizationDetails.mockResolvedValue(details());
  approveAuthorization.mockResolvedValue({
    data: { redirect_url: `${CALLBACK}?code=secret-code&state=s` },
    error: null,
  });
  denyAuthorization.mockResolvedValue({
    data: { redirect_url: `${CALLBACK}?error=access_denied&state=s` },
    error: null,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  getAuthorizationDetails.mockReset();
  approveAuthorization.mockReset();
  denyAuthorization.mockReset();
});

function supabaseCalls(): number {
  return (
    getAuthorizationDetails.mock.calls.length +
    approveAuthorization.mock.calls.length +
    denyAuthorization.mock.calls.length
  );
}

describe('decideConsent', () => {
  it('approves and redirects to the callback Supabase returned', async () => {
    await expect(decideConsent(idle, form('approve'))).rejects.toThrow(
      `redirect:${CALLBACK}?code=secret-code&state=s`,
    );
    expect(approveAuthorization).toHaveBeenCalledWith(ID, { skipBrowserRedirect: true });
    expect(denyAuthorization).not.toHaveBeenCalled();
  });

  it('denies and returns access_denied to the client', async () => {
    await expect(decideConsent(idle, form('deny'))).rejects.toThrow(
      `redirect:${CALLBACK}?error=access_denied&state=s`,
    );
    expect(denyAuthorization).toHaveBeenCalledWith(ID, { skipBrowserRedirect: true });
    expect(approveAuthorization).not.toHaveBeenCalled();
  });

  it.each([
    ['bad id', form('approve', '../admin')],
    ['bad decision', form('maybe')],
    ['no fields', new FormData()],
  ])('refuses %s without calling Supabase', async (_name, data) => {
    const result = await decideConsent(idle, data);
    expect(result.status).toBe('error');
    expect(supabaseCalls()).toBe(0);
  });

  it('sends a signed-out user to sign-in and back', async () => {
    viewer = { kind: 'signed-out' };
    await expect(decideConsent(idle, form('approve'))).rejects.toThrow(
      `redirect:/sign-in?next=%2Foauth%2Fconsent%3Fauthorization_id%3D${ID}`,
    );
    expect(supabaseCalls()).toBe(0);
  });

  it('refuses a non-member without calling Supabase', async () => {
    viewer = { kind: 'non-member', userId: USER };
    const result = await decideConsent(idle, form('approve'));
    expect(result).toEqual({
      status: 'error',
      message: 'Only household members can connect an app to Beryl.',
    });
    expect(supabaseCalls()).toBe(0);
  });

  it.each([
    [
      'details error',
      () =>
        getAuthorizationDetails.mockResolvedValue({
          data: null,
          error: { code: 'x', status: 404 },
        }),
    ],
    [
      'another user',
      () =>
        getAuthorizationDetails.mockResolvedValue(details({ user: { id: 'other', email: '' } })),
    ],
    [
      'another id',
      () =>
        getAuthorizationDetails.mockResolvedValue(details({ authorization_id: 'other_id_123' })),
    ],
    [
      'already answered',
      () =>
        getAuthorizationDetails.mockResolvedValue({
          data: { redirect_url: `${CALLBACK}?code=c` },
          error: null,
        }),
    ],
  ])('does not approve on %s', async (_name, setup) => {
    setup();
    const result = await decideConsent(idle, form('approve'));
    expect(result.status).toBe('error');
    expect(approveAuthorization).not.toHaveBeenCalled();
  });

  it('does not approve an app whose callback is not allowed', async () => {
    getAuthorizationDetails.mockResolvedValue(details({ redirect_uri: 'https://evil.example/cb' }));
    const result = await decideConsent(idle, form('approve'));
    expect(result.status).toBe('error');
    expect(approveAuthorization).not.toHaveBeenCalled();
  });

  it.each(['approve', 'deny'])(
    'does not follow a %s redirect that leaves the registered callback',
    async (decision) => {
      const bad = { data: { redirect_url: 'https://evil.example/cb?code=c' }, error: null };
      approveAuthorization.mockResolvedValue(bad);
      denyAuthorization.mockResolvedValue(bad);
      const result = await decideConsent(idle, form(decision));
      expect(result.status).toBe('error');
    },
  );

  it('reports a failed approval without logging secrets', async () => {
    approveAuthorization.mockResolvedValue({ data: null, error: { code: 'oops', status: 500 } });
    const result = await decideConsent(idle, form('approve'));
    expect(result.status).toBe('error');
    const logged = JSON.stringify((console.error as ReturnType<typeof vi.fn>).mock.calls);
    expect(logged).not.toContain(ID);
    expect(logged).not.toContain('secret-code');
  });

  it('never logs the id or the code on success', async () => {
    await expect(decideConsent(idle, form('approve'))).rejects.toThrow();
    const logged = JSON.stringify((console.error as ReturnType<typeof vi.fn>).mock.calls);
    expect(logged).not.toContain(ID);
    expect(logged).not.toContain('secret-code');
  });
});
