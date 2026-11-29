import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./actions', () => ({ fetchPicturesAction: vi.fn() }));

const { FetchPicturesForm, summaryText } = await import('./fetch-pictures-form');

describe('FetchPicturesForm', () => {
  it('offers only the allowed per-run limits, with the default chosen', () => {
    const markup = renderToStaticMarkup(
      <FetchPicturesForm choices={[5, 10, 20]} defaultChoice={10} />,
    );
    expect(markup.match(/<option/g)).toHaveLength(3);
    expect(markup).toMatch(/<option[^>]*value="10"[^>]*selected|selected[^>]*value="10"/);
    expect(markup).toContain('Fetch pictures');
  });
});

describe('summaryText', () => {
  it.each([
    [0, 0, 0, 'No recipes with a link and no picture are left.'],
    [5, 1, 0, 'Tried 5, added 1 picture. That is all of them.'],
    [5, 3, 7, 'Tried 5, added 3 pictures. 7 more to try.'],
    [
      5,
      3,
      null,
      'Tried 5, added 3 pictures. Could not count how many are left. You can run it again.',
    ],
  ])('%j tried, %j added, %j left', (tried, added, left, text) => {
    expect(summaryText(tried, added, left)).toBe(text);
  });
});
