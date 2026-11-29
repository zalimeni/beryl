import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./picture-actions', () => ({
  removePictureAction: vi.fn(),
  fetchPictureAction: vi.fn(),
  uploadPictureAction: vi.fn(),
}));

const { PictureSection } = await import('./picture-section');

const ID = '00000000-0000-4000-8000-0000000000c1';
const render = (src: string | undefined, hasLink: boolean) =>
  renderToStaticMarkup(<PictureSection recipeId={ID} src={src} hasLink={hasLink} />);

describe('PictureSection', () => {
  it('offers remove and fetch when there is a picture and a link', () => {
    const markup = render('https://files.invalid/a.webp?token=t', true);
    expect(markup).toContain('Remove picture');
    expect(markup).toContain('Fetch picture from the link');
    expect(markup).toContain('src="https://files.invalid/a.webp?token=t"');
  });

  it('offers no fetch without a link', () => {
    const markup = render('https://files.invalid/a.webp', false);
    expect(markup).not.toContain('Fetch picture from the link');
    expect(markup).toContain('Remove picture');
  });

  it('offers no remove without a picture, and says so', () => {
    const markup = render(undefined, true);
    expect(markup).not.toContain('Remove picture');
    expect(markup).toContain('This recipe has no picture.');
    expect(markup).toContain('Fetch picture from the link');
  });

  it('the upload field takes only the three accepted types', () => {
    const markup = render(undefined, false);
    expect(markup).toContain('type="file"');
    expect(markup).toContain('accept="image/jpeg,image/png,image/webp"');
  });

  it('every form carries the recipe id', () => {
    expect(render('https://files.invalid/a.webp', true).split(`value="${ID}"`)).toHaveLength(4);
  });
});
