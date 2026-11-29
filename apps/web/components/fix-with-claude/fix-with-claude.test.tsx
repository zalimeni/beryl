import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FixWithClaude } from './fix-with-claude';

describe('FixWithClaude', () => {
  it('shows a plain button and the connector hint, and no link yet', () => {
    const html = renderToStaticMarkup(<FixWithClaude />);
    expect(html).toContain('Fix with Claude');
    expect(html).toContain('Needs the Beryl connector in Claude.');
    expect(html).not.toContain('claude.ai');
  });

  it('builds a prompt for a recipe without throwing', () => {
    const id = 'aaaaaaaa-0000-4000-8000-000000000001';
    expect(renderToStaticMarkup(<FixWithClaude recipeId={id} />)).toContain('Fix with Claude');
  });
});
