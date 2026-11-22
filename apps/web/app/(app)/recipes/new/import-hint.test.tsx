import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ImportHint } from './import-hint';

describe('ImportHint', () => {
  const html = renderToStaticMarkup(<ImportHint />);

  it('links to the Import page', () => {
    expect(html).toContain('<a href="/import">import it from a link</a>');
  });

  it('reads as one plain line', () => {
    expect(html.replace(/<[^>]+>/g, '')).toBe('Or import it from a link.');
  });
});
