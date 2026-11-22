import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const WEB = join(__dirname, '..');
const source = (file: string) => readFileSync(join(WEB, file), 'utf8');

describe('the owner rule: a cook picture only in a panel or the intro of Import, Recipes, and Plan', () => {
  it.each([
    ['the top app bar', 'components/app-bar.tsx'],
    ['the About page', 'app/(app)/settings/about/page.tsx'],
  ])('%s has no pose picture', (_label, file) => {
    expect(source(file)).not.toContain('CookPicture');
  });

  it('the app bar holds no bust either', () => {
    expect(source('components/app-bar.tsx')).not.toContain('LogoBust');
  });

  it('the Import intro uses PageIntro, not a CookPicture of its own', () => {
    const page = source('app/(app)/import/page.tsx');
    expect(page).toContain('<PageIntro pose="sheet">');
    expect(page).not.toContain('cook-row');
  });

  it('the CSS hides only the intro picture, for a failed import, a finished one, or an empty list', () => {
    const css = source('components/app-bar.css');
    expect(css).toContain(".page:has([data-pose='worried']) [data-pose='thumbs-up']");
    expect(css).toContain(".cook-alert [data-pose='worried']) .cook-result [data-pose='worried']");
    expect(css).toContain('.page:has(.cook-alert [data-pose]) .page-intro-cook');
    expect(css).toContain('.page:has(.cook-result [data-pose]) .page-intro-cook');
    expect(css).toContain('.page:has(.empty .logo-bust) .page-intro-cook');
  });
});

describe.each([
  ['the Import page', 'app/(app)/import/page.tsx', 'pose="sheet"'],
  ['the Recipes page', 'app/(app)/recipes/page.tsx', 'pose="book"'],
  ['the New recipe page', 'app/(app)/recipes/new/page.tsx', 'pose="notepad"'],
  ['the Plan page', 'app/(app)/plan/page.tsx', 'pose="notepad" picture={entries.length > 0}'],
])('%s intro', (_label, file, needle) => {
  it(`uses PageIntro with ${needle}`, () => {
    expect(source(file)).toContain('<PageIntro');
    expect(source(file)).toContain(needle);
  });
});

it('the empty "To fix" list has no picture', () => {
  expect(source('app/(app)/import/to-fix/to-fix-section.tsx')).not.toContain('CookPicture');
});

describe.each([
  ['the empty Devices list', 'app/(app)/settings/devices/device-list.tsx', 'LogoBust'],
  ['the recipe list', 'app/(app)/recipes/recipe-results.tsx', 'LogoBust'],
  ['the recipe list', 'app/(app)/recipes/recipe-results.tsx', 'pose="book"'],
  ['the empty grocery list', 'app/(app)/groceries/page.tsx', 'pose="thumbs-up"'],
  ['the empty week', 'app/(app)/plan/page.tsx', 'pose="notepad"'],
  ['the first-admin claim', 'app/no-access/page.tsx', "'welcome'"],
])('%s', (_label, file, needle) => {
  it(`uses ${needle}`, () => {
    expect(source(file)).toContain(needle);
  });
});

describe('PickRecipeForm with no recipes', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.doMock('../app/(app)/plan/actions', () => ({
      pickRecipeAction: vi.fn(),
      logCookedAction: vi.fn(),
    }));
    vi.stubEnv('NEXT_PUBLIC_COOK_SRCS', JSON.stringify({ book: '/cook-book.png' }));
    vi.stubEnv('NEXT_PUBLIC_LOGO_BUST_SRC', '/logo-bust.png');
  });
  afterEach(() => vi.unstubAllEnvs());

  async function render(searched: boolean) {
    const { PickRecipeForm } = await import('../app/(app)/plan/add/pick-recipe-form');
    return renderToStaticMarkup(
      <PickRecipeForm
        day="2026-11-20"
        swapId={null}
        logging={false}
        currentRecipeId={null}
        recipes={[]}
        hasMore={false}
        searched={searched}
        suggestions={[]}
      />,
    );
  }

  it('shows the bust when a search finds nothing', async () => {
    const markup = await render(true);
    expect(markup).toContain('No recipes match that search.');
    expect(markup).toContain('src="/logo-bust.png"');
    expect(markup).not.toContain('data-pose');
  });

  it('shows the book pose when the book is empty', async () => {
    const markup = await render(false);
    expect(markup).toContain('No recipes in the book yet.');
    expect(markup).toContain('data-pose="book"');
  });
});

describe('the grocery list', () => {
  it('has no intro picture, and the picture sits only in the empty panel', () => {
    const page = source('app/(app)/groceries/page.tsx');
    expect(page).not.toContain('PageIntro');
    expect(page.match(/CookPicture pose/g)).toHaveLength(1);
    expect(page).toMatch(/view\.open\.length === 0 \? \(\s*<div className="empty">\s*<CookPicture/);
  });
});
