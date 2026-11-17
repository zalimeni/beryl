import { beforeEach, describe, expect, it, vi } from 'vitest';

const requireRole = vi.fn();
const rematchBatch = vi.fn();

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('../../../../lib/auth/session', () => ({ requireRole }));
vi.mock('../../../../lib/recipes/db', () => ({ createRecipesClient: async () => ({}) }));
vi.mock('../../../../lib/recipes/queries', () => ({ loadCatalog: async () => [] }));
vi.mock('../../../../lib/attention/rematch-lines', () => ({ rematchBatch }));

const { rematchLinesAction } = await import('./actions');
const { rematchIdle } = await import('../../../../lib/attention/rematch');

const CURSOR = '33333333-3333-4333-8333-333333333333';

function form(after?: string): FormData {
  const data = new FormData();
  if (after !== undefined) data.set('after', after);
  return data;
}

beforeEach(() => {
  requireRole.mockReset().mockResolvedValue({ userId: 'u', role: 'editor' });
  rematchBatch.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('rematchLinesAction', () => {
  it('asks for the recipe editor roles first, and stops when refused', async () => {
    requireRole.mockRejectedValue(new Error('redirect:/'));
    await expect(rematchLinesAction(rematchIdle, form())).rejects.toThrow('redirect:/');
    expect(requireRole).toHaveBeenCalledWith(['admin', 'editor']);
    expect(rematchBatch).not.toHaveBeenCalled();
  });

  it('runs one batch from the start and reports how many matched and remain', async () => {
    rematchBatch.mockResolvedValue({ read: 100, matched: 12, remaining: 40, next: CURSOR });
    const state = await rematchLinesAction(rematchIdle, form(''));
    expect(rematchBatch).toHaveBeenCalledWith(expect.anything(), expect.anything(), null);
    expect(state).toEqual({
      status: 'success',
      message:
        'Matched 12 lines out of 100 lines checked. 40 lines left to check. Press the button again to carry on.',
      next: CURSOR,
    });
  });

  it('carries on from the cursor', async () => {
    rematchBatch.mockResolvedValue({ read: 3, matched: 3, remaining: 0, next: null });
    const state = await rematchLinesAction(rematchIdle, form(CURSOR));
    expect(rematchBatch).toHaveBeenCalledWith(expect.anything(), expect.anything(), CURSOR);
    expect(state).toMatchObject({ status: 'success', next: null });
  });

  it('refuses a cursor that is not an id', async () => {
    const state = await rematchLinesAction(rematchIdle, form('nope'));
    expect(state.status).toBe('error');
    expect(rematchBatch).not.toHaveBeenCalled();
  });

  it.each([
    ['42501', 'You do not have permission to do that.'],
    [undefined, 'Something went wrong. Try again.'],
  ])('reports a database error with code %s plainly', async (code, message) => {
    rematchBatch.mockRejectedValue(new Error('x', { cause: { code } }));
    const state = await rematchLinesAction(rematchIdle, form(CURSOR));
    expect(state).toEqual({ status: 'error', message, next: CURSOR });
  });
});
