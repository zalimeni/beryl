import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BatchProvider, ScaledLine } from './batch';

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
