import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ListCard } from './list-card';

const render = (imageSrc?: string | null) =>
  renderToStaticMarkup(<ListCard href="/recipes/1" title="Apple pie" imageSrc={imageSrc} />);

describe('ListCard tile', () => {
  it.each([[undefined], [null], ['']])('keeps the letter with no picture (%j)', (imageSrc) => {
    const markup = render(imageSrc);
    expect(markup).toMatch(/<span class="swatch swatch-\d" aria-hidden="true">A<\/span>/);
    expect(markup).not.toContain('<img');
  });

  it('shows the picture in place of the letter', () => {
    const markup = render('https://files.invalid/sign/a-thumb.webp?token=t');
    expect(markup).toContain('src="https://files.invalid/sign/a-thumb.webp?token=t"');
    expect(markup).toContain('class="swatch swatch-image"');
    expect(markup).toContain('alt=""');
    expect(markup).toContain('loading="lazy"');
    expect(markup).not.toMatch(/aria-hidden="true">A</);
  });

  it('keeps the title as the one link, whatever the tile is', () => {
    for (const imageSrc of [undefined, 'https://files.invalid/x.webp']) {
      expect(render(imageSrc)).toMatch(/<a [^>]*href="\/recipes\/1"[^>]*>Apple pie<\/a>/);
    }
  });
});
