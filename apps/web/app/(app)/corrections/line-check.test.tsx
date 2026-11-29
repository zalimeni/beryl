import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { FixFormValues } from '../../../lib/corrections/fix-reading';

vi.mock('server-only', () => ({}));
// The actions run on the server and the router needs the app. The first render calls neither.
vi.mock('./actions', () => ({ reportWrongAction: vi.fn() }));
vi.mock('./sheet-actions', () => ({
  searchIngredientsAction: vi.fn(),
  sheetHintsAction: vi.fn(),
  saveSheetAction: vi.fn(),
  splitSheetAction: vi.fn(),
}));
vi.mock('../recipes/source-actions', () => ({ loadSourceDataAction: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn() }),
  usePathname: () => '/recipes/r1',
}));
vi.mock('../import/to-fix/notice', () => ({ useNotify: () => vi.fn() }));
import { LineCheck } from './line-check';

const initial: FixFormValues = {
  quantity: '2',
  quantityMax: '',
  unit: 'cup',
  ingredient: 'flour',
  note: '',
};

function render(over: { flagged: boolean; reason?: string | null }): string {
  return renderToStaticMarkup(
    <LineCheck lineId="l1" text="2 cups flour" initial={initial} {...over} />,
  );
}

describe('an unflagged line', () => {
  const markup = render({ flagged: false });

  it('shows an edit icon button named for the line, and no warning words', () => {
    expect(markup).toContain('<summary aria-label="Edit 2 cups flour">');
    expect(markup).toContain('<svg');
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).not.toContain('Check');
    expect(markup).not.toContain('line-flag');
  });

  it('keeps Fix line and Report wrong reading in the panel', () => {
    expect(markup).toContain('Fix line');
    expect(markup).toContain('Report wrong reading');
  });
});

describe('a flagged line', () => {
  const markup = render({ flagged: true, reason: 'No amount found.' });

  it.each([
    ['the reason', 'No amount found.'],
    ['a Fix button', '>Fix</button>'],
    ['a Fix label naming the line', 'aria-label="Fix line: 2 cups flour"'],
    ['the warning block', 'class="line-flag"'],
  ])('shows %s', (_label, needle) => {
    expect(markup).toContain(needle);
  });

  it('has no edit icon and no report form, since the line is already flagged', () => {
    expect(markup).not.toContain('Edit 2 cups flour');
    expect(markup).not.toContain('Report wrong reading');
    expect(markup).not.toContain('<details');
  });

  it('falls back to a plain reason when none is given', () => {
    expect(render({ flagged: true })).toContain('This line needs a check.');
  });
});
