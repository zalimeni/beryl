import { beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyValues } from '../../../lib/recipes/validate';

// Only the picture step of saveRecipeAction is under test here. Everything
// it calls is replaced.
class Redirect extends Error {
  constructor(readonly to: string) {
    super('redirect');
  }
}

const attachRecipeImage = vi.fn();
const saveRecipe = vi.fn();

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Redirect(to);
  },
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('../../../lib/auth/session', () => ({ requireRole: vi.fn(async () => undefined) }));
vi.mock('../../../lib/attention', () => ({ recordAttentionItem: vi.fn() }));
vi.mock('../../../lib/cooked/mutations', () => ({ logCookedToday: vi.fn() }));
vi.mock('../../../lib/plan/leftovers-prompt', () => ({ promptAfterCooked: vi.fn() }));
vi.mock('../../../lib/recipes/queries', () => ({
  isUuid: (value: string) => /^[0-9a-f-]{36}$/i.test(value),
  loadCatalog: vi.fn(async () => []),
}));
vi.mock('../../../lib/recipes/mutations', () => ({
  saveRecipe,
  deleteRecipe: vi.fn(),
  setRecipesStatus: vi.fn(),
  setRecipeStatus: vi.fn(),
}));
vi.mock('../../../lib/recipes/images/attach', () => ({ attachRecipeImage }));

const { saveRecipeAction } = await import('./actions');

const NEW_ID = '00000000-0000-4000-8000-0000000000c1';
const IDLE = { status: 'idle', values: emptyValues, fieldErrors: {}, message: '' } as never;

function form(extra: Record<string, string> = {}): FormData {
  const data = new FormData();
  const fields = {
    title: 'Apple pie',
    ingredients: '4 apples',
    steps: 'Bake it.',
    role: 'either',
    status: 'to_try',
    ...extra,
  };
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

async function save(data: FormData): Promise<string> {
  try {
    await saveRecipeAction(IDLE, data);
  } catch (error) {
    if (error instanceof Redirect) return error.to;
    throw error;
  }
  throw new Error('expected a redirect');
}

beforeEach(() => {
  attachRecipeImage.mockReset().mockResolvedValue({ ok: true, path: 'p' });
  saveRecipe.mockReset().mockResolvedValue({ ok: true, value: NEW_ID });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('saveRecipeAction and the picture', () => {
  it('fetches and keeps the picture of a new recipe, once it is saved', async () => {
    const to = await save(form({ image_source_url: 'https://cdn.example/pie.jpg' }));
    expect(attachRecipeImage).toHaveBeenCalledExactlyOnceWith(
      NEW_ID,
      'https://cdn.example/pie.jpg',
    );
    expect(saveRecipe.mock.invocationCallOrder[0]).toBeLessThan(
      attachRecipeImage.mock.invocationCallOrder[0]!,
    );
    expect(to).toContain(`/recipes/${NEW_ID}`);
  });

  it.each([
    ['there is no picture address', {}],
    ['the picture address is empty', { image_source_url: '' }],
    [
      'an existing recipe is saved',
      { id: NEW_ID, image_source_url: 'https://cdn.example/pie.jpg' },
    ],
  ])('does not fetch a picture when %s', async (_name, extra) => {
    await save(form(extra));
    expect(attachRecipeImage).not.toHaveBeenCalled();
  });

  it.each([
    [
      'the picture cannot be kept',
      () => attachRecipeImage.mockResolvedValue({ ok: false, reason: 'blocked' }),
    ],
    ['the picture step throws', () => attachRecipeImage.mockRejectedValue(new Error('x'))],
  ])('still saves the recipe when %s', async (_name, arrange) => {
    arrange();
    await expect(
      save(form({ image_source_url: 'https://cdn.example/pie.jpg' })),
    ).resolves.toContain(NEW_ID);
  });

  it('does not fetch a picture when the save fails', async () => {
    saveRecipe.mockResolvedValue({ ok: false, message: 'no' });
    const result = await saveRecipeAction(
      IDLE,
      form({ image_source_url: 'https://cdn.example/pie.jpg' }),
    );
    expect(result).toMatchObject({ status: 'error' });
    expect(attachRecipeImage).not.toHaveBeenCalled();
  });
});
