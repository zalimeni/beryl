import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LogoBadge, LogoBust, LogoMark } from './logo';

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

describe('LogoBadge', () => {
  it.each([
    ['an SVG logo file', '/logo.svg'],
    ['a PNG logo file', '/logo.png'],
  ])('with %s draws a decorative image at a comfortable size', (_label, src) => {
    const markup = renderToStaticMarkup(<LogoBadge src={src} />);
    expect(markup).toContain(`src="${src}"`);
    expect(markup).toContain('alt=""');
    expect(markup).toContain('width="160"');
    expect(markup).toContain('height="160"');
    expect(markup).not.toMatch(/Beryl/);
  });

  it.each([
    ['no logo file', ''],
    ['no setting at all', undefined],
  ])('with %s draws nothing, because the bar shows the placeholder', (_label, src) => {
    expect(renderToStaticMarkup(<LogoBadge src={src} />)).toBe('');
  });
});

describe('LogoBadge size', () => {
  it('takes a smaller side for the About page', () => {
    const markup = renderToStaticMarkup(<LogoBadge src="/logo.png" size={96} />);
    expect(markup).toContain('width="96"');
    expect(markup).toContain('height="96"');
  });
});

describe('LogoBust', () => {
  it.each([
    ['an SVG file', '/logo-bust.svg'],
    ['a PNG file', '/logo-bust.png'],
  ])('with %s draws a decorative image with the bust class', (_label, src) => {
    const markup = renderToStaticMarkup(<LogoBust src={src} />);
    expect(markup).toContain(`src="${src}"`);
    expect(markup).toContain('alt=""');
    expect(markup).toContain('class="logo-bust"');
    expect(markup).toContain('width="128"');
  });

  it('takes a size for an empty state', () => {
    expect(renderToStaticMarkup(<LogoBust src="/logo-bust.png" size={120} />)).toContain(
      'height="120"',
    );
  });

  it.each([
    ['no file', ''],
    ['no setting at all', undefined],
  ])('with %s draws nothing', (_label, src) => {
    expect(renderToStaticMarkup(<LogoBust src={src} />)).toBe('');
  });
});
