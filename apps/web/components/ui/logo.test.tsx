import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LogoMark } from './logo';

describe('LogoMark', () => {
  it.each([
    ['an SVG logo file', '/logo.svg', { images: 1, svgs: 0 }],
    ['a PNG logo file', '/logo.png', { images: 1, svgs: 0 }],
    ['no logo file', '', { images: 0, svgs: 1 }],
    ['no setting at all', undefined, { images: 0, svgs: 1 }],
  ])('with %s draws the right mark', (_label, src, expected) => {
    const markup = renderToStaticMarkup(<LogoMark src={src} />);
    expect({
      images: markup.match(/<img /g)?.length ?? 0,
      svgs: markup.match(/<svg /g)?.length ?? 0,
    }).toEqual(expected);
  });

  it.each([
    ['an SVG logo file', '/logo.svg'],
    ['a PNG logo file', '/logo.png'],
    ['no logo file', ''],
  ])('with %s shows no name as text and hides the mark from screen readers', (_label, src) => {
    const markup = renderToStaticMarkup(<LogoMark src={src} />);
    expect(markup).not.toMatch(/Beryl/);
    expect(markup).not.toMatch(/<text\b/);
    expect(markup).toMatch(src ? /alt=""/ : /aria-hidden="true"/);
  });

  it('uses the supplied image, at the logo height', () => {
    const markup = renderToStaticMarkup(<LogoMark src="/logo.svg" />);
    expect(markup).toContain('src="/logo.svg"');
    expect(markup).toContain('height="32"');
    expect(renderToStaticMarkup(<LogoMark src="/logo.png" />)).toContain('src="/logo.png"');
  });

  it('draws the placeholder B as a path in token-coloured shapes', () => {
    const markup = renderToStaticMarkup(<LogoMark src="" />);
    expect(markup).toContain('class="logo-tile-glyph"');
    expect(markup).toContain('class="logo-tile-fill"');
    expect(markup).toMatch(/<path [^>]*d="M22 12H54/);
  });
});
