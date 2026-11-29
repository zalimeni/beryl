import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

let path = '/groceries';
vi.mock('next/navigation', () => ({ usePathname: () => path }));

import { GroceryTabs } from './grocery-tabs';

beforeEach(() => {
  path = '/groceries';
});

describe('GroceryTabs', () => {
  it.each([
    ['/groceries', '/groceries'],
    ['/groceries/pantry', '/groceries/pantry'],
    ['/groceries/pantry/', '/groceries/pantry'],
  ])('on %s marks only %s as the current page', (current, href) => {
    path = current;
    const html = renderToStaticMarkup(<GroceryTabs />);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(new RegExp(`<a[^>]*aria-current="page"[^>]*href="${href}"`));
  });

  it('links List and Pantry in a labelled navigation', () => {
    const html = renderToStaticMarkup(<GroceryTabs />);
    expect(html).toContain('<nav aria-label="Grocery sections"');
    expect(html).toMatch(/href="\/groceries"[^>]*>List/);
    expect(html).toMatch(/href="\/groceries\/pantry"[^>]*>Pantry/);
  });

  it('draws nothing on the review page', () => {
    path = '/groceries/review';
    expect(renderToStaticMarkup(<GroceryTabs />)).toBe('');
  });
});
