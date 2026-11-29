import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const revalidatePath = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: (...a: unknown[]) => revalidatePath(...a) }));
const getViewer = vi.fn();
vi.mock('../../../../lib/auth/session', () => ({ getViewer: () => getViewer() }));
const fillEmptyTimeZone = vi.fn();
vi.mock('../../../../lib/preferences/client', () => ({
  createPreferencesClient: async () => ({ marker: 'client' }),
}));
vi.mock('../../../../lib/preferences/time-zone', () => ({
  fillEmptyTimeZone: (...a: unknown[]) => fillEmptyTimeZone(...a),
  roleMayFillTimeZone: (role: unknown) => role === 'admin' || role === 'editor',
}));

const { fillTimeZoneFromBrowser } = await import('./zone-actions');

beforeEach(() => {
  vi.clearAllMocks();
  fillEmptyTimeZone.mockResolvedValue('filled');
});

describe('fillTimeZoneFromBrowser', () => {
  it.each([
    ['admin', { kind: 'member', role: 'admin', userId: 'u' }, 'admin'],
    ['editor', { kind: 'member', role: 'editor', userId: 'u' }, 'editor'],
  ])('passes the verified role of %s', async (_name, viewer, role) => {
    getViewer.mockResolvedValue(viewer);
    await fillTimeZoneFromBrowser('America/New_York');
    expect(fillEmptyTimeZone).toHaveBeenCalledWith({ marker: 'client' }, role, 'America/New_York');
  });

  it.each([
    ['filled', true],
    ['not-empty', false],
    ['invalid', false],
    ['forbidden', false],
    ['failed', false],
  ])('result %s refreshes pages: %s', async (result, refreshes) => {
    getViewer.mockResolvedValue({ kind: 'member', role: 'editor', userId: 'u' });
    fillEmptyTimeZone.mockResolvedValue(result);
    expect(await fillTimeZoneFromBrowser('Europe/London')).toBe(result);
    expect(revalidatePath).toHaveBeenCalledTimes(refreshes ? 1 : 0);
  });

  it.each([
    ['a signed-in non-member', { kind: 'non-member', userId: 'u' }],
    ['a signed-out visitor', { kind: 'signed-out' }],
  ])('refuses %s before the database is touched', async (_name, viewer) => {
    getViewer.mockResolvedValue(viewer);
    expect(await fillTimeZoneFromBrowser('America/New_York')).toBe('forbidden');
    expect(fillEmptyTimeZone).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
