import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PageSkeleton, SkeletonFilters, SkeletonRecipeList } from './skeleton';

const count = (html: string, text: string) => html.split(text).length - 1;

describe('loading skeletons', () => {
  it('draws the search card as one search box and four filters', () => {
    const html = renderToStaticMarkup(<SkeletonFilters />);
    expect(count(html, 'skeleton-field')).toBe(5);
    expect(html).toContain('class="card"');
  });

  it.each([
    ['roomy', 'skeleton-roomy'],
    ['compact', 'skeleton-compact'],
  ])('draws a %s recipe list, for CSS to choose', (_density, className) => {
    expect(renderToStaticMarkup(<SkeletonRecipeList />)).toContain(className);
  });

  it('keeps room for the Select button above the list', () => {
    const html = renderToStaticMarkup(<SkeletonRecipeList />);
    expect(count(html, 'skeleton-toggle')).toBe(1);
    expect(html.indexOf('skeleton-toggle')).toBeLessThan(html.indexOf('skeleton-roomy'));
  });

  it('never draws a heading, and says it is loading', () => {
    const html = renderToStaticMarkup(
      <PageSkeleton titlePlaceholder back>
        <SkeletonFilters />
      </PageSkeleton>,
    );
    expect(html).not.toMatch(/<h\d/);
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-busy="true"');
  });
});
