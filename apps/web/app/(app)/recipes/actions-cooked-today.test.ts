import { beforeEach, describe, expect, it, vi } from 'vitest';

// Only the Leftovers step of cookedTodayAction (#460) is under test here.
const logCookedToday = vi.fn();
const promptAfterCooked = vi.fn();

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('../../../lib/auth/session', () => ({ requireRole: vi.fn(async () => undefined) }));
vi.mock('../../../lib/attention', () => ({ recordAttentionItem: vi.fn() }));
vi.mock('../../../lib/cooked/mutations', () => ({ logCookedToday }));
vi.mock('../../../lib/plan/leftovers-prompt', () => ({ promptAfterCooked }));
vi.mock('../../../lib/recipes/queries', () => ({ isUuid: () => true, loadCatalog: vi.fn() }));
vi.mock('../../../lib/recipes/mutations', () => ({}));
vi.mock('../../../lib/recipes/images/attach', () => ({ attachRecipeImage: vi.fn() }));

const { cookedTodayAction } = await import('./actions');

const RECIPE_ID = '00000000-0000-4000-8000-0000000000a1';
const ENTRY_ID = '00000000-0000-4000-8000-0000000000b2';
const PROMPT = {
  entryId: ENTRY_ID,
  recipeTitle: 'Test stew',
  plannedOn: '2026-11-25',
  days: ['2026-11-26'],
  defaultDay: '2026-11-26',
};

function form(): FormData {
  const data = new FormData();
  data.set('recipe_id', RECIPE_ID);
  return data;
}

describe('cookedTodayAction leftovers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('offers the card for a cook linked to a planned meal', async () => {
    logCookedToday.mockResolvedValue({ ok: true, cookedOn: '2026-11-25', planEntryId: ENTRY_ID });
    promptAfterCooked.mockResolvedValue(PROMPT);
    const state = await cookedTodayAction({ status: 'idle' }, form());
    expect(promptAfterCooked).toHaveBeenCalledWith(ENTRY_ID);
    expect(state).toMatchObject({ status: 'success', leftovers: PROMPT });
  });

  it('skips the card when the household does not want one', async () => {
    logCookedToday.mockResolvedValue({ ok: true, cookedOn: '2026-11-25', planEntryId: ENTRY_ID });
    promptAfterCooked.mockResolvedValue(null);
    const state = await cookedTodayAction({ status: 'idle' }, form());
    expect(state).toEqual({ status: 'success', message: 'Marked cooked today.' });
  });

  it('skips the card for a cook with no planned meal', async () => {
    logCookedToday.mockResolvedValue({ ok: true, cookedOn: '2026-11-25' });
    const state = await cookedTodayAction({ status: 'idle' }, form());
    expect(promptAfterCooked).not.toHaveBeenCalled();
    expect(state).toEqual({ status: 'success', message: 'Marked cooked today.' });
  });

  it('shows the error and no card when the cook fails', async () => {
    logCookedToday.mockResolvedValue({ ok: false, message: 'Nope.' });
    const state = await cookedTodayAction({ status: 'idle' }, form());
    expect(promptAfterCooked).not.toHaveBeenCalled();
    expect(state).toEqual({ status: 'error', message: 'Nope.' });
  });
});
