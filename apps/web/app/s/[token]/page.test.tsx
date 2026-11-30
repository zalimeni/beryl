import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SharedRecipe } from '../../../lib/sharing/shared-recipe';

const load = vi.fn();
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-real-ip': '192.0.2.1' }) }));
vi.mock('../../../lib/sharing/queries', () => ({
  loadSharedRecipe: (...args: unknown[]) => load(...args),
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

const recipe: SharedRecipe = {
  title: '<img src=x onerror=alert(1)> Pie',
  sourceName: 'Gran',
  sourceUrl: 'javascript:alert(1)',
  servings: 4,
  activeMinutes: 15,
  unattendedMinutes: null,
  tags: ['<b>tag</b>'],
  steps: ['Bake <script>alert(1)</script>'],
  notes: 'Family <i>note</i>',
  ingredients: [{ section: null, text: '2 eggs <u>' }],
};

async function render(): Promise<string> {
  const { default: Page } = await import('./page');
  return renderToStaticMarkup(await Page({ params: Promise.resolve({ token: 'T' }) }));
}

beforeEach(() => load.mockReset());

describe('the shared recipe page', () => {
  it('passes the token and the client address to the lookup', async () => {
    load.mockResolvedValue(recipe);
    await render();
    expect(load).toHaveBeenCalledWith('T', '192.0.2.1');
  });

  it('draws all recipe text as plain text', async () => {
    load.mockResolvedValue(recipe);
    const html = await render();
    expect(html).not.toMatch(/<(script|img|b|i|u)[\s>/]/i);
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('Family &lt;i&gt;note&lt;/i&gt;');
  });

  it('shows the owner line, notes, and no unsafe link', async () => {
    load.mockResolvedValue(recipe);
    const html = await render();
    expect(html).toContain('A good recipe is a secret worth sharing.');
    expect(html).toContain('Family');
    expect(html).not.toContain('javascript:');
  });

  it('links only to sign-in', async () => {
    load.mockResolvedValue({ ...recipe, sourceUrl: 'https://example.test/pie' });
    const html = await render();
    const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((match) => match[1]);
    expect(hrefs.sort()).toEqual(['/sign-in', 'https://example.test/pie']);
    expect(html).toContain('rel="noopener noreferrer nofollow"');
  });

  it('shows no hidden field names or member data', async () => {
    load.mockResolvedValue(recipe);
    const html = await render();
    for (const word of ['Last cooked', 'Retired', 'reviewed', 'status']) {
      expect(html).not.toContain(word);
    }
  });

  it.each([null, undefined])('a missing recipe (%s) is not found', async (value) => {
    load.mockResolvedValue(value ?? null);
    await expect(render()).rejects.toThrow('NEXT_NOT_FOUND');
  });
});
