import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { RecipeSearchForm } from './recipe-search-form';

vi.mock('next/form', () => ({
  default: ({ children, action }: { children: React.ReactNode; action: string }) => (
    <form action={action}>{children}</form>
  ),
}));

function render(tag: string | null, clearTagHref = '/recipes') {
  return renderToStaticMarkup(
    <RecipeSearchForm
      q=""
      status="active"
      role={null}
      maxActive={null}
      reviewed={null}
      tag={tag}
      clearTagHref={clearTagHref}
      select={false}
      filtered={tag !== null}
    />,
  );
}

describe('RecipeSearchForm tag filter', () => {
  it('shows nothing about tags when none is chosen', () => {
    const markup = render(null);
    expect(markup).not.toContain('name="tag"');
    expect(markup).not.toContain('Remove tag filter');
  });

  it.each<[string, string, string]>([
    ['a plain tag', 'soup', 'soup'],
    ['a tag with markup characters', '<b>"a" & b</b>', '&lt;b&gt;&quot;a&quot; &amp; b&lt;/b&gt;'],
  ])('shows %s as text, keeps it for a new search, and offers to remove it', (_n, tag, escaped) => {
    const markup = render(tag, '/recipes?q=leek');
    expect(markup).toContain(`<input type="hidden" name="tag" value="${escaped}"/>`);
    expect(markup).toContain(`<span class="pill pill-plain">${escaped}</span>`);
    expect(markup).toMatch(/<a [^>]*href="\/recipes\?q=leek"[^>]*>Remove tag filter<\/a>/);
  });
});

describe('RecipeSearchForm max active minutes', () => {
  it('says beside the field that recipes with no active time are left out', () => {
    const markup = render(null);
    expect(markup).toContain('aria-describedby="maxActive-hint"');
    expect(markup).toContain(
      '<p id="maxActive-hint" class="hint">Recipes with no active time are left out.</p>',
    );
  });
});
