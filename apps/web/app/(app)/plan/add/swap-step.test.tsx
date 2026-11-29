import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../actions', () => ({ pickRecipeAction: vi.fn() }));
vi.mock('./swap-step.css', () => ({}));

const { SwapStep } = await import('./swap-step');

const props = {
  day: '2026-11-23',
  entryId: 'e1',
  recipeId: 'r2',
  oldTitle: 'Chilli',
  newTitle: 'Stew',
  leftoverDays: ['Wednesday 25 November', 'Thursday 26 November'],
  hasBatch: true,
  initialBatch: 3,
  cancelHref: '/plan',
};

describe('SwapStep', () => {
  it('lists the days, ticks Keep leftovers, and starts at the guessed batch', () => {
    const html = renderToStaticMarkup(<SwapStep {...props} />);
    expect(html).toContain('Wednesday 25 November');
    expect(html).toContain('Thursday 26 November');
    expect(html).toMatch(/<input[^>]*type="checkbox"[^>]*name="keep_leftovers"[^>]*checked/);
    expect(html).toContain('name="batch" value="3"');
    expect(html).toMatch(/aria-pressed="true"[^>]*aria-label="Batch 3"/);
    expect(html).toContain('depend on the batch');
    expect(html).toContain('name="leftovers_step"');
  });

  it('has no batch for a meal that cannot have one', () => {
    const html = renderToStaticMarkup(<SwapStep {...props} hasBatch={false} />);
    expect(html).not.toContain('name="batch"');
  });
});
