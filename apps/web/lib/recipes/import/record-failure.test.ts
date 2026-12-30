import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const attention = {
  addCaptionToOpenFailure: vi.fn(async () => undefined),
  hasOpenImportFailure: vi.fn(async () => false),
  recordAttentionItem: vi.fn(async () => ({ ok: true, id: 'item' })),
};
vi.mock('../../attention', () => attention);

/** The open items the lookup finds. */
let open: { detail: { url: string } }[] = [];
const query = {
  select: () => query,
  eq: () => query,
  is: () => query,
  like: () => query,
  limit: async () => ({ data: open, error: null }),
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
    [`${POST}?img_index=3&igsh=abc`],
    ['https://www.instagram.com/reel/AbCdE12345/'],
    ['https://instagram.com/reels/AbCdE12345'],
  ])('reuses the open item stored as %s', async (url) => {
    open = [{ detail: { url } }];
    expect(await recordFailedImport(POST, outcome)).toBe(false);
    expect(attention.recordAttentionItem).not.toHaveBeenCalled();
    expect(attention.addCaptionToOpenFailure).toHaveBeenCalledWith(url, 'Comment for it.');
  });

  it('does not take another post with a similar code for this one', async () => {
    open = [{ detail: { url: 'https://www.instagram.com/p/AbCdE12345xyz/' } }];
    expect(await recordFailedImport(POST, outcome)).toBe(true);
  });

  it('records nothing for a fetch that failed', async () => {
    const timedOut = { ...outcome, reason: 'timeout', noRecipe: false };
    expect(await recordFailedImport(POST, timedOut)).toBe(false);
    expect(attention.recordAttentionItem).not.toHaveBeenCalled();
  });
});
