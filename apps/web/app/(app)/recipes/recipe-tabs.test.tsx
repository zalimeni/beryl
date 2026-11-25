import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CountBadge } from './count-badge';
import { RecipeTabs, type RecipeTabId } from './recipe-tabs';

function tabs(current: RecipeTabId, count?: number) {
  return renderToStaticMarkup(
    <RecipeTabs
      current={current}
      count={count === undefined ? null : <CountBadge count={count} />}
    />,
  );
}

describe('RecipeTabs', () => {
  it.each([
    ['recipes', '/recipes'],
    ['to-fix', '/recipes/to-fix'],
  ] as const)('marks only the %s tab as the current page', (current, href) => {
    const html = tabs(current);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(new RegExp(`<a[^>]*aria-current="page"[^>]*href="${href}"`));
  });

  it.each([
    ['Recipes', '/recipes'],
    ['To fix', '/recipes/to-fix'],
  ])('links the %s tab to its own address', (label, href) => {
    expect(tabs('recipes')).toMatch(new RegExp(`href="${href}"[^>]*>${label}`));
  });

  it('is a labelled navigation list', () => {
    const html = tabs('recipes');
    expect(html).toContain('<nav aria-label="Recipe sections"');
    expect(html).toContain('<ul>');
  });

  it.each([
    [3, '3', ', 3 items'],
    [1, '1', ', 1 item'],
  ])('shows an open count of %i on To fix, with words for screen readers', (n, shown, words) => {
    const html = tabs('recipes', n);
    expect(html).toContain(`<span aria-hidden="true">${shown}</span>`);
    expect(html).toContain(`<span class="visually-hidden">${words}</span>`);
    // The badge sits inside the To fix link only.
    expect(html.match(/recipe-tab-badge/g)).toHaveLength(1);
    expect(html.indexOf('recipe-tab-badge')).toBeGreaterThan(
      html.indexOf('href="/recipes/to-fix"'),
    );
  });

  it.each([0, -1])('shows no badge for a count of %i', (n) => {
    expect(tabs('to-fix', n)).not.toContain('recipe-tab-badge');
  });

  it('shows no badge when there is no count yet', () => {
    expect(tabs('recipes')).not.toContain('recipe-tab-badge');
  });
});
