import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ConnectorStatus, CONNECT_HELP_HREF } from './connector-status';
import { FixWithClaude } from './fix-with-claude';

const NOW = new Date('2026-11-30T12:00:00Z');
const NEUTRAL = 'Uses the Beryl connector in Claude.';
const HELP = `href="${CONNECT_HELP_HREF}"`;

describe('FixWithClaude', () => {
  it('shows a link that opens Claude with the prompt, and a copy button', () => {
    const html = renderToStaticMarkup(<FixWithClaude />);
    expect(html).toContain('Fix with Claude');
    expect(html).toContain('href="https://claude.ai/new?q=Use%20the%20Beryl%20connector.');
    expect(html).toContain('Copy prompt');
  });

  it.each([
    [
      'used a day ago',
      '2026-11-29T12:00:00Z',
      ['✓', 'Connected to Claude, last used 1 day ago'],
      [],
    ],
    [
      'used 40 days ago',
      '2026-10-20T12:00:00Z',
      ['✓', 'Connected to Claude, last used 41 days ago'],
      [NEUTRAL],
    ],
    [
      'used a year ago',
      '2025-11-30T12:00:00Z',
      ['✓', 'Connected to Claude, last used 365 days ago'],
      [NEUTRAL],
    ],
    ['no record', null, [NEUTRAL, HELP], ['✓', 'Connected to Claude', 'Not connected']],
    ['lookup failed', undefined, [NEUTRAL, HELP], ['✓', 'Connected to Claude', 'Not connected']],
  ])('connector status when %s', (_name, lastUsedAt, shown, hidden) => {
    const html = renderToStaticMarkup(<ConnectorStatus lastUsedAt={lastUsedAt} now={NOW} />);
    for (const text of shown) expect(html).toContain(text);
    for (const text of hidden) expect(html).not.toContain(text);
  });

  it('passes the connector time through to the status', () => {
    const html = renderToStaticMarkup(<FixWithClaude connectorLastUsedAt={null} />);
    expect(html).toContain(NEUTRAL);
  });

  it('builds a prompt for a recipe without throwing', () => {
    const id = 'aaaaaaaa-0000-4000-8000-000000000001';
    expect(renderToStaticMarkup(<FixWithClaude recipeId={id} />)).toContain('Fix with Claude');
  });
});
