import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// The actions need the server. This test only draws the closed button.
vi.mock('./basket-actions', () => ({ addToBasket: vi.fn(), sendBasketNow: vi.fn() }));

const { AddToBasketButton } = await import('./basket-confirmation');

describe('AddToBasketButton', () => {
  it.each([
    ['Add to groceries', 'btn btn-secondary'],
    ['Add the week to groceries', 'btn btn-primary'],
  ])('draws a button labelled "%s"', (label, className) => {
    const markup = renderToStaticMarkup(
      <AddToBasketButton
        entries={[{ recipeId: 'r1', batch: 1 }]}
        label={label}
        className={className}
      />,
    );
    expect(markup).toMatch(
      new RegExp(`<button type="button" class="${className}"[^>]*>${label}</button>`),
    );
  });

  it('does not draw the sheet content until an add has happened', () => {
    const markup = renderToStaticMarkup(
      <AddToBasketButton entries={[{ recipeId: 'r1', batch: 1 }]} label="Add to groceries" />,
    );
    expect(markup).not.toContain('Review and send');
    expect(markup).not.toContain('Send now');
    expect(markup).not.toContain('role="alert"');
  });
});
