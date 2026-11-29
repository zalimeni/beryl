import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FixWithClaude } from './fix-with-claude';

describe('FixWithClaude', () => {
  it('shows a link that opens Claude with the prompt, a copy button, and the connector hint', () => {
    const html = renderToStaticMarkup(<FixWithClaude />);
    expect(html).toContain('Fix with Claude');
    expect(html).toContain('href="https://claude.ai/new?q=Use%20the%20Beryl%20connector.');
    expect(html).toContain('Copy prompt');
    expect(html).toContain('Needs the Beryl connector in Claude.');
  });

  it('builds a prompt for a recipe without throwing', () => {
    const id = 'aaaaaaaa-0000-4000-8000-000000000001';
    expect(renderToStaticMarkup(<FixWithClaude recipeId={id} />)).toContain('Fix with Claude');
  });
});
