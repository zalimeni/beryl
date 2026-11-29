import { beforeEach, describe, expect, it, vi } from 'vitest';

// Only the swap branch of pickRecipeAction (#448) is under test here.
const swapPlanEntry = vi.fn();
const redirect = vi.fn(() => {
  throw new Error('NEXT_REDIRECT');
});

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ redirect }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('../../../lib/auth/session', () => ({ requireRole: vi.fn(async () => undefined) }));
vi.mock('../../../lib/plan/swap', () => ({ swapPlanEntry }));
vi.mock('../../../lib/plan/mutations', () => ({}));
vi.mock('../../../lib/plan/leftovers-prompt', () => ({}));
vi.mock('../../../lib/cooked/mutations', () => ({}));

const { pickRecipeAction } = await import('./actions');

const ENTRY = '00000000-0000-4000-8000-0000000000a1';
const RECIPE = '00000000-0000-4000-8000-0000000000b2';

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries({ swap: ENTRY, recipe_id: RECIPE, ...fields })) {
    data.set(name, value);
  }
  return data;
}

describe('pickRecipeAction swap', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    swapPlanEntry.mockResolvedValue({ ok: true, plannedOn: '2026-11-23' });
  });

  it.each([
    ['no leftovers step', {}, { leftoversStep: false, keepLeftovers: false }],
    [
      'keep ticked',
      { leftovers_step: '1', keep_leftovers: '1', batch: '2' },
      { leftoversStep: true, keepLeftovers: true, batch: 2 },
    ],
    [
      'keep unticked',
      { leftovers_step: '1', batch: '1' },
      { leftoversStep: true, keepLeftovers: false, batch: 1 },
    ],
  ])('passes %s to the swap and goes back to the week', async (_name, fields, expected) => {
    await expect(pickRecipeAction({ status: 'idle' }, form(fields))).rejects.toThrow(
      'NEXT_REDIRECT',
    );
    expect(swapPlanEntry).toHaveBeenCalledWith({
      entryId: ENTRY,
      recipeId: RECIPE,
      shownLeftovers: [],
      ...expected,
    });
    expect(redirect).toHaveBeenCalledWith('/plan?week=2026-11-23#day-2026-11-23');
  });

  it('shows the error and stays on the form when the swap fails', async () => {
    swapPlanEntry.mockResolvedValue({ ok: false, message: 'Nope.' });
    const state = await pickRecipeAction({ status: 'idle' }, form({ leftovers_step: '1' }));
    expect(state).toEqual({ status: 'error', message: 'Nope.' });
    expect(redirect).not.toHaveBeenCalled();
  });

  it('goes back to the step when the leftovers changed', async () => {
    swapPlanEntry.mockResolvedValue({
      ok: false,
      message: 'The leftovers have changed. Look again, then swap.',
      review: { plannedOn: '2026-11-23' },
    });
    await expect(pickRecipeAction({ status: 'idle' }, form({}))).rejects.toThrow('NEXT_REDIRECT');
    expect(redirect).toHaveBeenCalledWith(
      `/plan/add?on=2026-11-23&swap=${ENTRY}&to=${RECIPE}&changed=1`,
    );
  });

  it('refuses a bad batch before any write', async () => {
    const state = await pickRecipeAction({ status: 'idle' }, form({ batch: '9' }));
    expect(state.status).toBe('error');
    expect(swapPlanEntry).not.toHaveBeenCalled();
  });
});
