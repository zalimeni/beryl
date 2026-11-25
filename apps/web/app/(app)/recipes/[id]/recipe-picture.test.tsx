import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RecipePicture } from './recipe-picture';

describe('RecipePicture', () => {
  it.each([[undefined], ['']])('draws nothing without a picture (%j)', (src) => {
    expect(renderToStaticMarkup(<RecipePicture src={src} />)).toBe('');
  });

  it('draws the picture from the signed address, as decoration', () => {
    const markup = renderToStaticMarkup(
      <RecipePicture src="https://files.invalid/sign/a.webp?token=t" />,
    );
    const img = /<img[^>]*>/.exec(markup)?.[0] ?? '';
    expect(img).toContain('src="https://files.invalid/sign/a.webp?token=t"');
    expect(img).toContain('alt=""');
    expect(img).toMatch(/referrer-?policy="no-referrer"/i);
    expect(markup).toContain('class="recipe-picture"');
  });
});
