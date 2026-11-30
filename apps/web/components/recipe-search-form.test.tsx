import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { RecipeCourse } from '../lib/recipes/types';
import { RecipeSearchForm } from './recipe-search-form';

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }) }));

vi.mock('next/form', () => ({
  default: ({ children, action }: { children: React.ReactNode; action: string }) => (
    <form action={action}>{children}</form>
  ),
}));

function render(tag: string | null, clearTagHref = '/recipes') {
  return renderToStaticMarkup(
    <RecipeSearchForm
      q=""
      status="all"
      time={null}
      source={null}
      sort="title"
      reviewed={null}
      course={null}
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

function options(markup: string, name: string): string[][] {
  const menu = new RegExp(`<select id="${name}" name="${name}"[^>]*>(.*?)</select>`, 's').exec(
    markup,
  )![1]!;
  return [...menu.matchAll(/<option value="([^"]*)"[^>]*>([^<]*)</g)].map((m) => [m[1]!, m[2]!]);
}

describe('RecipeSearchForm time, source, and sort', () => {
  const markup = render(null);

  it('has a Status menu with All, Keep, and To try only', () => {
    expect(options(markup, 'status')).toEqual([
      ['all', 'All'],
      ['keep', 'Keep'],
      ['to_try', 'To try'],
    ]);
  });

  it('has no Role filter and no max-minutes box', () => {
    expect(markup).not.toContain('name="role"');
    expect(markup).not.toContain('name="maxActive"');
  });

  it.each([
    [
      'time',
      [
        ['', 'Any time'],
        ['30', 'Under 30 min'],
        ['60', 'Under 1 h'],
      ],
    ],
    [
      'source',
      [
        ['', 'Any'],
        ['instagram', 'Instagram'],
        ['paprika', 'Paprika'],
        ['link', 'Web link'],
        ['shared', 'Shared from phone'],
        ['hand', 'Added by hand'],
      ],
    ],
    [
      'sort',
      [
        ['title', 'Title'],
        ['newest', 'Newest added'],
        ['oldest', 'Oldest added'],
      ],
    ],
  ])('has the %s menu', (name, expected) => {
    expect(options(markup, name)).toEqual(expected);
  });
});

describe('RecipeSearchForm course filter', () => {
  function renderCourse(course: RecipeCourse | null) {
    return renderToStaticMarkup(
      <RecipeSearchForm
        q=""
        status="all"
        time={null}
        source={null}
        sort="title"
        reviewed={null}
        course={course}
        tag={null}
        clearTagHref="/recipes"
        select={false}
        filtered={course !== null}
      />,
    );
  }

  it('has a Course menu with Any and the eight courses', () => {
    const markup = renderCourse(null);
    const menu = /<select id="course" name="course"[^>]*>(.*?)<\/select>/s.exec(markup)![1]!;
    expect([...menu.matchAll(/<option value="([^"]*)"/g)].map((match) => match[1])).toEqual([
      '',
      'main',
      'side',
      'dessert',
      'breakfast',
      'baking',
      'snack',
      'drink',
      'component',
    ]);
    expect(markup).toContain('<label for="course">Course</label>');
  });

  it('shows the chosen course as selected', () => {
    expect(renderCourse('dessert')).toMatch(
      /<option value="dessert" selected="">Dessert<\/option>/,
    );
  });
});
