import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import SharedNotAvailable from './not-found';

describe('the not available page', () => {
  const html = renderToStaticMarkup(<SharedNotAvailable />);

  it('is the same for every call, and names no recipe', () => {
    expect(renderToStaticMarkup(<SharedNotAvailable />)).toBe(html);
    expect(html).toContain('This link is not available');
  });

  it('links only to sign-in', () => {
    expect([...html.matchAll(/href="([^"]*)"/g)].map((match) => match[1])).toEqual(['/sign-in']);
  });
});
