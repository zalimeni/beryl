import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CoursePills } from './course-pills';

describe('CoursePills', () => {
  it('shows nothing without courses', () => {
    expect(renderToStaticMarkup(<CoursePills courses={[]} />)).toBe('');
  });

  it('shows each course as a plain-label link to the filtered list', () => {
    const markup = renderToStaticMarkup(<CoursePills courses={['main', 'side']} />);
    expect(markup).toContain('aria-label="Courses"');
    expect(markup).toMatch(/<a [^>]*href="\/recipes\?course=main"[^>]*>Main<\/a>/);
    expect(markup).toMatch(/<a [^>]*href="\/recipes\?course=side"[^>]*>Side<\/a>/);
  });
});
