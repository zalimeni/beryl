import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('PageIntro', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv(
      'NEXT_PUBLIC_COOK_SRCS',
      JSON.stringify({ sheet: '/cook-sheet.png', book: '/cook-book.png' }),
    );
    vi.stubEnv('NEXT_PUBLIC_LOGO_BUST_SRC', '/logo-bust.png');
  });
  afterEach(() => vi.unstubAllEnvs());

  async function render(pose: 'sheet' | 'book' | 'notepad', picture?: boolean) {
    const { PageIntro } = await import('./page-intro');
    return renderToStaticMarkup(
      <PageIntro pose={pose} picture={picture}>
        The line.
      </PageIntro>,
    );
  }

  it.each([
    ['sheet', undefined, '/cook-sheet.png'],
    ['book', true, '/cook-book.png'],
    ['notepad', true, '/logo-bust.png'],
  ] as const)('shows the %s picture at 72px, with an empty alt', async (pose, picture, src) => {
    const markup = await render(pose, picture);
    expect(markup).toContain(`src="${src}"`);
    expect(markup).toContain('width="72"');
    expect(markup).toContain('height="72"');
    expect(markup).toContain('alt=""');
    expect(markup).toContain('class="logo-bust page-intro-cook"');
    expect(markup).toContain(`data-pose="${pose}"`);
  });

  it('puts the picture before one paragraph with the text', async () => {
    const markup = await render('sheet');
    expect(markup.replace(/^<link[^>]*>/, '')).toMatch(
      /^<div class="page-intro"><img [^>]*\/><p>The line\.<\/p><\/div>$/,
    );
  });

  it('keeps the text and drops the picture when picture is false', async () => {
    const markup = await render('book', false);
    expect(markup).not.toContain('<img');
    expect(markup).toContain('<p>The line.</p>');
  });
});

describe('the intro CSS', () => {
  it.each([
    ['display', 'flex'],
    ['align-items', 'center'],
    ['gap', 'var(--space-3)'],
    ['margin-bottom', 'var(--space-4)'],
  ])('sets %s to %s', async (property, value) => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const css = readFileSync(join(__dirname, 'ui/ui.css'), 'utf8');
    const block = css.slice(css.indexOf('.page-intro {'));
    expect(block.slice(0, block.indexOf('}'))).toContain(`${property}: ${value};`);
  });
});
