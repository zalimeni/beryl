import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const calls: string[] = [];
let deleted: { id: string }[] | null = [{ id: 'r1' }];
let deleteError: { code?: string; message: string } | null = null;
let removeResult: boolean | Error = true;

const removeRecipeImages = vi.fn(async (_client: unknown, id: string) => {
  calls.push(`remove-images:${id}`);
  if (removeResult instanceof Error) throw removeResult;
  return removeResult;
});

vi.mock('./images/storage', () => ({ removeRecipeImages }));
vi.mock('./db', () => ({
  describeDbError: (error: { message: string }) => error.message,
  createRecipesClient: async () => ({
    from: (table: string) => ({
      delete: () => ({
        eq: (_column: string, id: string) => ({
          select: async () => {
            calls.push(`delete-row:${table}:${id}`);
            return { data: deleted, error: deleteError };
          },
        }),
      }),
    }),
  }),
}));

const { deleteRecipe } = await import('./mutations');

beforeEach(() => {
  calls.length = 0;
  deleted = [{ id: 'r1' }];
  deleteError = null;
  removeResult = true;
  removeRecipeImages.mockClear();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('deleting a recipe deletes its picture', () => {
  it('deletes the row, then the files in its folder', async () => {
    expect(await deleteRecipe('r1')).toEqual({ ok: true, value: undefined });
    expect(calls).toEqual(['delete-row:recipes:r1', 'remove-images:r1']);
  });

  it.each([
    ['the recipe is not found', () => (deleted = [])],
    ['the delete returns no rows', () => (deleted = null)],
    ['the delete fails', () => (deleteError = { code: '42501', message: 'no' })],
  ])('keeps the files when %s', async (_name, arrange) => {
    arrange();
    expect((await deleteRecipe('r1')).ok).toBe(false);
    expect(removeRecipeImages).not.toHaveBeenCalled();
  });

  it.each([
    ['the files cannot be removed', false],
    ['removing the files throws', new Error('storage down')],
  ])('still deletes the recipe when %s', async (_name, result) => {
    removeResult = result;
    expect(await deleteRecipe('r1')).toEqual({ ok: true, value: undefined });
    expect(removeRecipeImages).toHaveBeenCalledWith(expect.anything(), 'r1');
  });
});
