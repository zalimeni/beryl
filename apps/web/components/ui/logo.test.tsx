import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Logo } from './logo';

/** How many times the name Beryl is drawn as text, and how many images. */
function count(markup: string) {
  return {
    names: markup.match(/>Beryl</g)?.length ?? 0,
    images: markup.match(/<img /g)?.length ?? 0,
  };
}

describe('Logo', () => {
  it.each([
    ['no logo file', '', { names: 1, images: 0 }],
    ['no setting at all', undefined, { names: 1, images: 0 }],
    ['a logo file', '/logo.svg', { names: 1, images: 1 }],
  ])('with %s shows the name once and the right images', (_label, src, expected) => {
    expect(count(renderToStaticMarkup(<Logo src={src} />))).toEqual(expected);
  });

  it('draws the image with no alt text, because the name is beside it', () => {
    const markup = renderToStaticMarkup(<Logo src="/logo.svg" />);
    expect(markup).toContain('src="/logo.svg"');
    expect(markup).toContain('alt=""');
  });

  it('puts the image before the name', () => {
    const markup = renderToStaticMarkup(<Logo src="/logo.svg" />);
    expect(markup.indexOf('<img ')).toBeLessThan(markup.indexOf('>Beryl<'));
  });
});
