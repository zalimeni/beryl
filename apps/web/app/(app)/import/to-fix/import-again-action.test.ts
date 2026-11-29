import { beforeEach, describe, expect, it, vi } from 'vitest';
import { idle } from '../../../../lib/forms';

const requireRole = vi.fn();
const loadReplaceItem = vi.fn();
const replaceSavedFromPage = vi.fn();
const resolveItem = vi.fn();

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('../../../../lib/auth/session', () => ({ requireRole }));
vi.mock('../../../../lib/attention/replace-item-db', () => ({ loadReplaceItem }));
vi.mock('../../../../lib/recipes/import/replace-saved', () => ({ replaceSavedFromPage }));
vi.mock('../../../../lib/attention/mutations', () => ({ resolveItem }));

const { keepMineAction, replaceImportedAgainAction } = await import('./actions');

const ITEM = '22222222-2222-4222-8222-222222222222';
const RECIPE = '11111111-1111-4111-8111-111111111111';
const open = {
  kind: 'import_again',
  recipe_id: RECIPE,
  resolved_at: null,
  detail: { url: 'https://other.example/' },
  recipe_source_url: 'https://a.example/soup',
};

function form(id = ITEM): FormData {
  const data = new FormData();
  data.set('id', id);
  return data;
}

beforeEach(() => {
  requireRole.mockReset().mockResolvedValue({ userId: 'u', role: 'editor' });
  loadReplaceItem.mockReset().mockResolvedValue(open);
  replaceSavedFromPage.mockReset().mockResolvedValue({ ok: true, id: RECIPE, source: 's' });
  resolveItem.mockReset().mockResolvedValue({ ok: true, value: undefined });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('replaceImportedAgainAction', () => {
  it('asks for the recipe editor roles first, and stops when refused', async () => {
    requireRole.mockRejectedValue(new Error('redirect:/'));
    await expect(replaceImportedAgainAction(idle, form())).rejects.toThrow('redirect:/');
    expect(requireRole).toHaveBeenCalledWith(['admin', 'editor']);
    expect(replaceSavedFromPage).not.toHaveBeenCalled();
  });

  it('replaces from the address the recipe is saved with, not the one on the item, then resolves it', async () => {
    const state = await replaceImportedAgainAction(idle, form());
    expect(replaceSavedFromPage).toHaveBeenCalledWith('https://a.example/soup', RECIPE);
    expect(resolveItem).toHaveBeenCalledWith(ITEM, 'u');
    expect(state).toEqual({ status: 'success', message: 'Replaced with the new copy.' });
  });

  it('ignores any address or recipe sent by the browser', async () => {
    const data = form();
    data.set('url', 'https://evil.example/');
    data.set('recipeId', '33333333-3333-4333-8333-333333333333');
    await replaceImportedAgainAction(idle, data);
    expect(replaceSavedFromPage).toHaveBeenCalledWith('https://a.example/soup', RECIPE);
  });

  it.each([
    ['an id that is not an id', 'nope', open],
    ['an item that is not found', ITEM, null],
    ['an item already resolved', ITEM, { ...open, resolved_at: 'now' }],
    ['another kind of item', ITEM, { ...open, kind: 'import_failed' }],
    ['an Instagram post', ITEM, { ...open, recipe_source_url: 'https://www.instagram.com/p/x/' }],
  ])('refuses %s and replaces nothing', async (_name, id, row) => {
    loadReplaceItem.mockResolvedValue(row);
    const state = await replaceImportedAgainAction(idle, form(id));
    expect(state.status).toBe('error');
    expect(replaceSavedFromPage).not.toHaveBeenCalled();
    expect(resolveItem).not.toHaveBeenCalled();
  });

  it('shows the reason and leaves the item open when the replace fails', async () => {
    replaceSavedFromPage.mockResolvedValue({ ok: false, message: 'Nothing was changed.' });
    expect(await replaceImportedAgainAction(idle, form())).toEqual({
      status: 'error',
      message: 'Nothing was changed.',
    });
    expect(resolveItem).not.toHaveBeenCalled();
  });

  it('reports a failed lookup plainly', async () => {
    loadReplaceItem.mockRejectedValue(new Error('x'));
    expect((await replaceImportedAgainAction(idle, form())).status).toBe('error');
  });
});

describe('keepMineAction', () => {
  it('resolves the item and replaces nothing', async () => {
    expect(await keepMineAction(idle, form())).toEqual({
      status: 'success',
      message: 'Kept yours.',
    });
    expect(resolveItem).toHaveBeenCalledWith(ITEM, 'u', {
      url: 'https://other.example/',
      resolution: 'kept',
    });
    expect(replaceSavedFromPage).not.toHaveBeenCalled();
  });

  it('keeps nothing for an item that is gone or already resolved', async () => {
    loadReplaceItem.mockResolvedValue({ ...open, resolved_at: '2026-11-29T10:00:00Z' });
    expect((await keepMineAction(idle, form())).status).toBe('error');
    loadReplaceItem.mockResolvedValue(null);
    expect((await keepMineAction(idle, form())).status).toBe('error');
    expect(resolveItem).not.toHaveBeenCalled();
  });

  it('shows an error when the item cannot be resolved', async () => {
    resolveItem.mockResolvedValue({ ok: false, message: 'Already resolved.' });
    expect(await keepMineAction(idle, form())).toEqual({
      status: 'error',
      message: 'Already resolved.',
    });
  });
});
