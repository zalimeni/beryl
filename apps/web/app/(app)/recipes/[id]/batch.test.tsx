import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AddToGroceriesLink, BatchProvider, groceriesHref, ScaledLine } from './batch';

const line = { originalText: '200 g pasta', quantity: 200, quantityMax: null, unit: 'g' };

describe('BatchProvider', () => {
  it('offers the five chips and starts at 1', () => {
    const markup = renderToStaticMarkup(
      <BatchProvider servings={4}>
        <ScaledLine line={line} flagged={false} />
      </BatchProvider>,
    );
    expect(markup.match(/<button/g)).toHaveLength(5);
    expect(markup).toContain('×½');
    expect(markup).toMatch(
      /aria-label="Batch 1"[^>]*>|aria-pressed="true"[^>]*aria-label="Batch 1"/,
    );
    expect(markup).toContain('Serves 4');
    expect(markup).toContain('200 g pasta');
  });

  it('shows no servings text when servings are unknown', () => {
    const markup = renderToStaticMarkup(<BatchProvider servings={null}>{null}</BatchProvider>);
    expect(markup).not.toContain('Serves');
  });
});

describe('Add to groceries', () => {
  it.each([
    [1, '/groceries/review?recipes=r1'],
    [0.5, '/groceries/review?recipes=r1&batch=r1:0.5'],
    [2, '/groceries/review?recipes=r1&batch=r1:2'],
    [4, '/groceries/review?recipes=r1&batch=r1:4'],
  ])('batch %s links to %s', (batch, href) => {
    expect(groceriesHref('r1', batch)).toBe(href);
  });

  it('links at batch 1 before a chip is pressed', () => {
    const markup = renderToStaticMarkup(
      <BatchProvider servings={4}>
        <AddToGroceriesLink recipeId="r1" />
      </BatchProvider>,
    );
    expect(markup).toContain('href="/groceries/review?recipes=r1"');
  });
});
