import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { detailEntries } from '../../../../lib/attention/detail';
import { DetailValue } from './detail-value';

function render(text: string): string {
  const [entry] = detailEntries({ note: text });
  if (!entry) throw new Error('no entry');
  return renderToStaticMarkup(createElement(DetailValue, { entry }));
}

describe('DetailValue first render', () => {
  it.each([
    ['short text', 'hello', false],
    ['text of exactly 500 characters', 'a'.repeat(500), false],
    ['text of 501 characters', 'a'.repeat(501), true],
    ['text of 5,000 characters', 'a'.repeat(5000), true],
  ])('%s: controls shown is %s', (_name, text, controls) => {
    const html = render(text);
    expect(html.includes('aria-expanded="false"')).toBe(controls);
    expect(html.includes('>Show all<')).toBe(controls);
    expect(html.includes('>Copy<')).toBe(controls);
  });

  it('shows 500 characters of 5,000 while collapsed', () => {
    const html = render('a'.repeat(5000));
    expect(html).toContain(`${'a'.repeat(499)}…`);
    expect(html).not.toContain('a'.repeat(500));
  });
});
