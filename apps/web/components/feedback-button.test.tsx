import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ usePathname: () => '/plan' }));
vi.mock('../app/(app)/settings/feedback/actions', () => ({ sendFeedback: vi.fn() }));

import { FeedbackButton } from './feedback-button';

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
    expect(css).toMatch(/bottom: calc\(var\(--tab-bar-height\) \+ env\(safe-area-inset-bottom\)/);
  });

  it('stays under the tab bar layer and clears the safe area at the right', () => {
    expect(css).toMatch(/z-index: 10;/);
    expect(css).toMatch(/right: max\(var\(--space-4\), env\(safe-area-inset-right\)\)/);
  });

  it('steps aside on pages with their own pinned bar of actions', () => {
    for (const selector of ['.recipe-form .form-actions', '.bulk-bar', '.review-send']) {
      expect(css).toContain(selector);
    }
  });

  it('keeps the tap target at least 44px', () => {
    expect(css).toContain('inline-size: var(--tap-min)');
  });
});
