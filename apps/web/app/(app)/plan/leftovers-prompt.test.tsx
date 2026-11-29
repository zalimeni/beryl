import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

describe('LeftoversPrompt', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.doMock('./actions', () => ({
      planLeftoversAction: vi.fn(),
      freezeLeftoversAction: vi.fn(),
    }));
  });

  async function render(onNone?: () => void): Promise<string> {
    const { LeftoversPrompt } = await import('./leftovers-prompt');
    return renderToStaticMarkup(
      createElement(LeftoversPrompt, {
        entryId: 'entry-1',
        title: 'Test stew',
        plannedOn: '2026-11-25',
        days: ['2026-11-26', '2026-11-27', '2026-11-28'],
        defaultDay: '2026-11-27',
        hint: 'No rush.',
        onNone,
      }),
    );
  }

  it.each([
    ['the question', 'Leftovers?'],
    ['Plan them', 'Plan them'],
    ['Freeze them', 'Freeze them'],
    ['None', 'None'],
    ['a day label', 'Friday 27 November'],
    ['the cooked meal', 'Test stew is cooked.'],
  ])('shows %s', async (_name, text) => {
    expect(await render()).toContain(text);
  });

  it('prefills the next free day', async () => {
    expect(await render()).toMatch(/<option value="2026-11-27" selected/);
  });

  it('closes with a link to the week and sends nothing', async () => {
    expect(await render()).toContain('href="/plan?week=2026-11-25#day-2026-11-25"');
  });

  it('closes with a button, not a link, where a handler is given', async () => {
    const html = await render(() => {});
    expect(html).toMatch(/<button type="button"[^>]*>None<\/button>/);
    expect(html).not.toContain('href="/plan?week=');
  });
});
