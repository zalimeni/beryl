import { beforeEach, describe, expect, it, vi } from 'vitest';
import { idle } from '../../../../lib/forms';

const requireRole = vi.fn();
const select = vi.fn();
const eqStatus = vi.fn();
const eq = vi.fn(() => ({ select, eq: eqStatus }));
const update = vi.fn(() => ({ eq }));
const from = vi.fn(() => ({ update }));

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('../../../../lib/auth/session', () => ({ requireRole }));
vi.mock('../../../../lib/groceries/db', () => ({
  createGroceriesClient: async () => ({ from }),
  describeDbError: (_error: unknown, what: string) => `Could not ${what}.`,
}));

const { triageFeedback } = await import('./actions');

const ID = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  data.set('id', ID);
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

beforeEach(() => {
  requireRole.mockReset().mockResolvedValue({ userId: 'u', role: 'admin' });
  update.mockClear();
  eq.mockClear();
  eqStatus.mockReset().mockResolvedValue({ error: null });
  select.mockReset().mockResolvedValue({ data: [{ id: ID }], error: null });
});

describe('triageFeedback', () => {
  it('saving an issue number sets new feedback to triaged, and only new', async () => {
    const state = await triageFeedback(idle, form({ intent: 'issue', issue_number: '#42' }));
    expect(update).toHaveBeenNthCalledWith(1, { issue_number: 42 });
    expect(update).toHaveBeenNthCalledWith(2, { status: 'triaged' });
    expect(eqStatus).toHaveBeenCalledWith('status', 'new');
    expect(state).toEqual({ status: 'success', message: 'Issue number saved.' });
  });

  it('clearing the issue number leaves the status alone', async () => {
    await triageFeedback(idle, form({ intent: 'issue', issue_number: '' }));
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith({ issue_number: null });
  });

  it('a status button changes only the status', async () => {
    await triageFeedback(idle, form({ intent: 'dismissed' }));
    expect(update).toHaveBeenCalledWith({ status: 'dismissed' });
  });

  it('refuses a bad issue number without writing', async () => {
    const state = await triageFeedback(idle, form({ intent: 'issue', issue_number: 'x' }));
    expect(state.status).toBe('error');
    expect(update).not.toHaveBeenCalled();
  });
});
