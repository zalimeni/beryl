import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ usePathname: () => '/plan' }));
vi.mock('../app/(app)/settings/feedback/actions', () => ({ sendFeedback: vi.fn() }));

import { FeedbackButton, ReportImportButton } from './feedback-button';

describe('ReportImportButton', () => {
  const markup = renderToStaticMarkup(<ReportImportButton recipeId={null} />);

  it('is a button named "Report this import" with a sheet of the same name', () => {
    expect(markup).toMatch(/<button[^>]*type="button"[^>]*>Report this import<\/button>/);
    expect(markup).toContain('aria-label="Report this import"');
  });

  it('draws no form until it is open', () => {
    expect(markup).not.toContain('<textarea');
  });
});

const css = readFileSync(join(__dirname, 'feedback-button.css'), 'utf8');

describe('FeedbackButton', () => {
  const markup = renderToStaticMarkup(<FeedbackButton />);

  it('is a button named "Send feedback"', () => {
    expect(markup).toMatch(/<button[^>]*type="button"[^>]*>.*Send feedback<\/span><\/button>/s);
  });

  it('opens a dialog with the same name, and draws no form until it is open', () => {
    expect(markup).toContain('<dialog');
    expect(markup).toContain('aria-label="Send feedback"');
    expect(markup).not.toContain('<textarea');
  });

  it('hides its icon from screen readers', () => {
    expect(markup).toContain('aria-hidden="true"');
  });
});

describe('feedback-button.css', () => {
  it('keeps the button above the tab bar on a phone', () => {
    expect(css).toMatch(
      /bottom: calc\(\s*var\(--tab-bar-height\) \+ env\(safe-area-inset-bottom\)/,
    );
  });

  it('stays under the tab bar layer and clears the safe area at the right', () => {
    expect(css).toMatch(/z-index: 10;/);
    expect(css).toMatch(/right: max\(var\(--space-4\), env\(safe-area-inset-right\)\)/);
  });

  it('never hides the button, wherever the page pins a bar', () => {
    expect(css).not.toContain('display: none');
  });

  it.each([
    ['.recipe-form .form-actions', '5rem'],
    ['.bulk-bar', '11.5rem'],
    ['.review-send', '4rem'],
    ['.sticky-actions', '4.5rem'],
    ['.sticky-actions .plan-leftovers', '21rem'],
  ])('floats above the pinned bar %s by %s', (selector, lift) => {
    const rule = new RegExp(
      `body:has\\(${selector.replace(/[.]/g, '\\.')}\\) \\{\\s*--feedback-lift: ${lift};`,
    );
    expect(css).toMatch(rule);
  });

  it('adds the lift to the button position and to the page padding, on a phone and wide', () => {
    expect(css.match(/var\(--feedback-lift, 0px\)/g)).toHaveLength(4);
  });

  it('keeps the tap target at least 44px', () => {
    expect(css).toContain('inline-size: var(--tap-min)');
  });
});
