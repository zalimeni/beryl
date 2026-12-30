import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RECIPE_EDITOR_ROLES } from '../../../lib/recipes/access';

// Which change the select bar's one action makes. The database calls are
// replaced; the reading of the form is real.

const requireRole = vi.fn();
const setRecipesStatus = vi.fn();
const setRecipesTag = vi.fn();
const revalidatePath = vi.fn();

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath }));
vi.mock('../../../lib/auth/session', () => ({ requireRole }));
vi.mock('../../../lib/attention', () => ({ recordAttentionItem: vi.fn() }));
vi.mock('../../../lib/cooked/mutations', () => ({ logCookedToday: vi.fn() }));
vi.mock('../../../lib/plan/leftovers-prompt', () => ({ promptAfterCooked: vi.fn() }));
vi.mock('../../../lib/recipes/queries', () => ({ isUuid: vi.fn(), loadCatalog: vi.fn() }));
vi.mock('../../../lib/recipes/mutations', () => ({
  saveRecipe: vi.fn(),
  deleteRecipe: vi.fn(),
  setRecipeStatus: vi.fn(),
  setRecipesStatus,
  setRecipesTag,
}));
vi.mock('../../../lib/recipes/images/attach', () => ({ attachRecipeImage: vi.fn() }));

const { changeSelectedAction } = await import('./actions');

const ID = '00000000-0000-4000-8000-0000000000c1';
const IDLE = { status: 'idle' } as const;

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  data.set('id', ID);
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

beforeEach(() => {
  revalidatePath.mockReset();
  requireRole.mockReset().mockResolvedValue(undefined);
  setRecipesStatus.mockReset().mockResolvedValue({ ok: true, value: 1 });
  setRecipesTag.mockReset().mockResolvedValue({ ok: true, value: 1 });
});

describe('changeSelectedAction', () => {
  it('adds a tag and leaves the status alone', async () => {
    const state = await changeSelectedAction(IDLE, form({ tagAction: 'add', tag: 'Bad Title' }));
    expect(requireRole).toHaveBeenCalledExactlyOnceWith(RECIPE_EDITOR_ROLES);
    expect(setRecipesTag).toHaveBeenCalledExactlyOnceWith([ID], 'bad title', true);
    expect(setRecipesStatus).not.toHaveBeenCalled();
    expect(state).toEqual({
      status: 'success',
      message: 'Added “bad title” to 1 recipe.',
      tag: 'bad title',
    });
  });

  it('sets the status and ignores text left in the tag box', async () => {
    const state = await changeSelectedAction(IDLE, form({ status: 'keep', tag: 'bad title' }));
    expect(requireRole).toHaveBeenCalledExactlyOnceWith(RECIPE_EDITOR_ROLES);
    expect(setRecipesStatus).toHaveBeenCalledExactlyOnceWith([ID], 'keep');
    expect(setRecipesTag).not.toHaveBeenCalled();
    expect(state).toEqual({ status: 'success', message: 'Marked 1 recipe as keep.' });
  });

  it('changes nothing when the role is refused', async () => {
    requireRole.mockRejectedValue(new Error('redirect'));
    await expect(changeSelectedAction(IDLE, form({ status: 'keep' }))).rejects.toThrow();
    expect(setRecipesStatus).not.toHaveBeenCalled();
    expect(setRecipesTag).not.toHaveBeenCalled();
  });

  // The browser keeps visited pages (#533), so every change must revalidate,
  // a failed one too: an earlier batch may have been saved.
  it.each([
    ['a status change', { status: 'keep' }, true],
    ['a failed status change', { status: 'keep' }, false],
    ['a tag change', { tagAction: 'remove', tag: 'x' }, true],
    ['a failed tag change', { tagAction: 'add', tag: 'x' }, false],
  ] as [string, Record<string, string>, boolean][])(
    'revalidates the list after %s',
    async (_name, fields, ok) => {
      const result = ok ? { ok, value: 1 } : { ok, message: 'No.' };
      setRecipesStatus.mockResolvedValue(result);
      setRecipesTag.mockResolvedValue(result);
      await changeSelectedAction(IDLE, form(fields));
      expect(revalidatePath).toHaveBeenCalledExactlyOnceWith('/recipes');
    },
  );
});
