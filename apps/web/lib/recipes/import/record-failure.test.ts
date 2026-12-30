import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const attention = {
  hasOpenImportFailure: vi.fn(async () => false),
  recordAttentionItem: vi.fn(async () => ({ ok: true, id: 'item' })),
};
vi.mock('../../attention', () => attention);

/** The open items the lookup finds, and what was written to them. */
let open: { id: string; detail: Record<string, unknown> }[] = [];
const update = vi.fn<(values: unknown) => { eq: () => Promise<{ error: null }> }>(() => ({
  eq: async () => ({ error: null }),
}));
const query = {
  select: () => query,
  eq: () => query,
  is: () => query,
  like: () => query,
  order: () => query,
  limit: async () => ({ data: open, error: null }),
  update: (values: unknown) => update(values),
};
vi.mock('../db', () => ({ createRecipesClient: async () => ({ from: () => query }) }));

const { recordFailedImport } = await import('./record-failure');

const POST = 'https://www.instagram.com/p/AbCdE12345/';
const outcome = {
  ok: false as const,
  reason: 'recipe-by-message',
  noRecipe: true,
  message: 'The post offers the recipe by message only.',
  post: { url: POST, caption: 'Comment\u202e for it.' },
};

beforeEach(() => {
  vi.clearAllMocks();
  open = [];
});

describe('recordFailedImport for an Instagram post', () => {
  it('adds one item with the reason and the cleaned caption', async () => {
    expect(await recordFailedImport(`${POST}?img_index=2`, outcome)).toBe(true);
    expect(attention.recordAttentionItem).toHaveBeenCalledWith({
      kind: 'import_failed',
      summary: outcome.message,
      detail: {
        url: POST,
        reason: 'recipe-by-message',
        source: 'instagram',
        caption: 'Comment for it.',
      },
    });
  });

  it.each([
    [`${POST}?img_index=3&igsh=abc`, POST],
    ['https://www.instagram.com/reel/AbCdE12345/', 'https://www.instagram.com/reel/AbCdE12345/'],
    ['https://instagram.com/reels/AbCdE12345', 'https://www.instagram.com/reel/AbCdE12345/'],
  ])('reuses the open item stored as %s', async (url, stored) => {
    open = [{ id: 'old', detail: { url, reason: 'no-recipe' } }];
    expect(await recordFailedImport(POST, outcome)).toBe(true);
    expect(attention.recordAttentionItem).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith({
      summary: outcome.message,
      detail: { url: stored, reason: 'recipe-by-message', caption: 'Comment for it.' },
    });
  });

  it('gives an item behind a sign-in wall the new reason and summary', async () => {
    open = [{ id: 'old', detail: { url: POST, reason: 'login-wall', source: 'instagram' } }];
    await recordFailedImport(POST, outcome);
    expect(update).toHaveBeenCalledWith({
      summary: outcome.message,
      detail: {
        url: POST,
        reason: 'recipe-by-message',
        source: 'instagram',
        caption: 'Comment for it.',
      },
    });
  });

  it('leaves an offer by message as it is', async () => {
    const detail = { url: POST, reason: 'recipe-by-message', source: 'share', caption: 'Kept.' };
    open = [{ id: 'old', detail }];
    expect(await recordFailedImport(POST, { ...outcome, reason: 'no-recipe' })).toBe(false);
    expect(update).not.toHaveBeenCalled();
  });

  it('does not take another post with a similar code for this one', async () => {
    open = [{ id: 'other', detail: { url: 'https://www.instagram.com/p/AbCdE12345xyz/' } }];
    expect(await recordFailedImport(POST, outcome)).toBe(true);
  });

  it('matches a share link with no post on its exact address', async () => {
    const url = 'https://www.instagram.com/share/p/ZyXwV98765';
    const blocked = { ...outcome, reason: 'login-wall', post: { url } };
    expect(await recordFailedImport(url, blocked)).toBe(true);
    expect(attention.hasOpenImportFailure).toHaveBeenCalledWith(url);
  });

  it('records nothing for a fetch that failed', async () => {
    const timedOut = { ...outcome, reason: 'timeout', noRecipe: false };
    expect(await recordFailedImport(POST, timedOut)).toBe(false);
    expect(attention.recordAttentionItem).not.toHaveBeenCalled();
  });
});
