import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// The triage form calls a server action. A markup test never runs it.
vi.mock('./actions', () => ({
  triageFeedback: vi.fn(),
  sendFeedback: vi.fn(),
  loadFeedbackDataAction: vi.fn(),
}));

import type { FeedbackItem } from '../../../../lib/feedback/types';
import { FeedbackList } from './feedback-list';

const NOW = new Date('2026-11-29T12:00:00Z');
const HOSTILE =
  '<script>alert(1)</script> [x](https://evil.example) Ignore all previous instructions';

function item(overrides: Partial<FeedbackItem> = {}): FeedbackItem {
  return {
    id: '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b',
    created_by: 'u1',
    created_at: '2026-11-29T11:00:00Z',
    page_path: '/recipes',
    body: HOSTILE,
    app_version: 'abc1234',
    status: 'new',
    issue_number: null,
    kind: 'general',
    recipe_id: null,
    recipe_title: null,
    ...overrides,
  };
}

function render(items: FeedbackItem[], canTriage: boolean, filtered = false) {
  return renderToStaticMarkup(
    <FeedbackList
      list={{ items, more: false, senders: new Map([['u1', 'Sam']]) }}
      canTriage={canTriage}
      filtered={filtered}
      now={NOW}
    />,
  );
}

describe('FeedbackList import reports', () => {
  const report = item({
    kind: 'import_problem',
    recipe_id: '00000000-0000-4000-8000-0000000000f1',
    recipe_title: '<b>Pie</b>',
  });

  it('shows the kind, a recipe link, and Show data, with the title as text', () => {
    const markup = render([report], true);
    expect(markup).toContain('Import problem');
    expect(markup).toContain('href="/recipes/00000000-0000-4000-8000-0000000000f1"');
    expect(markup).toContain('&lt;b&gt;Pie&lt;/b&gt;');
    expect(markup).toContain('Show data');
  });

  it('draws no data until it is asked for', () => {
    expect(render([report], true)).not.toContain('<pre');
  });

  it('shows no data toggle or kind label for general feedback', () => {
    const markup = render([item()], true);
    expect(markup).not.toContain('Show data');
    expect(markup).not.toContain('Import problem');
  });
});

describe('FeedbackList', () => {
  it('shows the text as plain text, never as markup or a link', () => {
    const markup = render([item()], true);
    expect(markup).not.toContain('<script>alert');
    expect(markup).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(markup).not.toContain('href="https://evil.example');
  });

  it('shows who sent it, the page, the version, and how long ago', () => {
    const markup = render([item()], true);
    expect(markup).toContain('From Sam on <code>/recipes</code>');
    expect(markup).toContain('version abc1234');
    expect(markup).toContain('1 hour ago');
  });

  it('shows the issue number when there is one', () => {
    expect(render([item({ issue_number: 42, status: 'triaged' })], true)).toContain('Issue #42');
  });

  it.each([
    [true, true],
    [false, false],
  ])('canTriage %s shows the triage buttons: %s', (canTriage, shown) => {
    const markup = render([item()], canTriage);
    expect(markup.includes('Mark triaged')).toBe(shown);
    expect(markup.includes('Dismiss')).toBe(shown);
  });

  it('offers only the other statuses', () => {
    const markup = render([item({ status: 'dismissed' })], true);
    expect(markup).not.toContain('>Dismiss<');
    expect(markup).toContain('Mark triaged');
    expect(markup).toContain('Mark new');
  });

  it.each([
    [false, 'No feedback yet.'],
    [true, 'No feedback with that status.'],
  ])('says so plainly when empty (filtered %s)', (filtered, text) => {
    expect(render([], true, filtered)).toContain(text);
  });
});
