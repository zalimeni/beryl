import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const countBasket = vi.fn();
vi.mock('../lib/groceries/basket', () => ({ countBasket: () => countBasket() }));

const { BasketBadge } = await import('./basket-badge');

beforeEach(() => {
  countBasket.mockReset();
});

describe('BasketBadge', () => {
  it.each([
    [1, '1 recipe in the basket'],
    [3, '3 recipes in the basket'],
  ])('shows %s with words for a screen reader', async (count, words) => {
    countBasket.mockResolvedValue(count);
    const markup = renderToStaticMarkup(await BasketBadge());
    expect(markup).toContain(`aria-hidden="true">${count}<`);
    expect(markup).toContain(`, ${words}`);
  });

  it('shows nothing at zero', async () => {
    countBasket.mockResolvedValue(0);
    expect(await BasketBadge()).toBeNull();
  });

  it('shows nothing when the count fails, and logs the code only', async () => {
    countBasket.mockRejectedValue(new Error('count basket', { cause: { code: '42501' } }));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await BasketBadge()).toBeNull();
    expect(spy).toHaveBeenCalledWith('nav: count basket failed', { code: '42501' });
    spy.mockRestore();
  });
});
