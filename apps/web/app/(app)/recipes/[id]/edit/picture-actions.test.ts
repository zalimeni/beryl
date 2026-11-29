import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const requireRole = vi.fn(async () => undefined);
vi.mock('../../../../../lib/auth/session', () => ({ requireRole }));
vi.mock('../../../../../lib/recipes/db', () => ({ createRecipesClient: vi.fn(async () => ({})) }));

const uploadPictureBytes = vi.fn();
const removeRecipePicture = vi.fn();
const fetchPictureFromLink = vi.fn();
vi.mock('../../../../../lib/recipes/images/replace', () => ({
  uploadPictureBytes,
  removeRecipePicture,
  fetchPictureFromLink,
  PICTURE_FAILURE_MESSAGES: { size: 'too big', 'no-recipe': 'not found', page: 'page' },
}));

const { fetchPictureAction, removePictureAction, uploadPictureAction } =
  await import('./picture-actions');

const ID = '00000000-0000-4000-8000-0000000000c1';
const IDLE = { status: 'idle' } as const;

function form(extra: Record<string, string | Blob> = {}): FormData {
  const data = new FormData();
  data.set('id', ID);
  for (const [name, value] of Object.entries(extra)) data.set(name, value);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('the picture actions', () => {
  it.each([
    ['remove', removePictureAction],
    ['fetch', fetchPictureAction],
    ['upload', uploadPictureAction],
  ])('%s checks the role and the recipe id', async (_name, action) => {
    const result = await action(IDLE, form({ id: 'nope' }));
    expect(requireRole).toHaveBeenCalledWith(['admin', 'editor']);
    expect(result).toEqual({ status: 'error', message: 'not found' });
  });

  it('remove reports success', async () => {
    removeRecipePicture.mockResolvedValue({ ok: true, path: null });
    expect(await removePictureAction(IDLE, form())).toEqual({
      status: 'success',
      message: 'Picture removed.',
    });
  });

  it('fetch reports the reason in plain words', async () => {
    fetchPictureFromLink.mockResolvedValue({ ok: false, reason: 'page' });
    expect(await fetchPictureAction(IDLE, form())).toEqual({ status: 'error', message: 'page' });
  });

  it('upload refuses a missing or empty file before reading it', async () => {
    expect((await uploadPictureAction(IDLE, form())).status).toBe('error');
    expect((await uploadPictureAction(IDLE, form({ picture: new Blob([]) }))).status).toBe('error');
    expect(uploadPictureBytes).not.toHaveBeenCalled();
  });

  it('upload refuses a file over 5 MB before reading it', async () => {
    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'pie.jpg');
    expect(await uploadPictureAction(IDLE, form({ picture: big }))).toEqual({
      status: 'error',
      message: 'too big',
    });
    expect(uploadPictureBytes).not.toHaveBeenCalled();
  });

  it('upload hands the bytes to the checked path, whatever the name or type says', async () => {
    uploadPictureBytes.mockResolvedValue({ ok: true, path: 'p' });
    const file = new File([new Uint8Array([1, 2, 3])], 'x.svg', { type: 'image/svg+xml' });
    expect((await uploadPictureAction(IDLE, form({ picture: file }))).status).toBe('success');
    expect(uploadPictureBytes).toHaveBeenCalledWith({}, ID, new Uint8Array([1, 2, 3]));
  });
});
