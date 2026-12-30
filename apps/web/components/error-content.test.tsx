import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { digestOf, ERROR_LINE, ErrorContent, logDigest } from './error-content';

const path = vi.hoisted(() => ({ current: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => path.current }));
// The real shell reads the session. A stand-in bar shows where the page sits.
vi.mock('./app-shell', () => ({
  AppShell: () => <header className="app-bar">bar</header>,
}));
vi.mock('./refresh-on-return', () => ({ RefreshOnReturn: () => null }));
vi.mock('./fill-time-zone', () => ({ FillTimeZone: () => null }));
// The provider's server action reads the session.
vi.mock('../app/(app)/import/run-actions', () => ({ importChangedAction: async () => undefined }));

const { default: AppError } = await import('../app/(app)/error');
const { default: AppLayout } = await import('../app/(app)/layout');
const { default: GlobalError } = await import('../app/global-error');

const ID = '3f2b8c1e-5d4a-4e7b-9a60-1c2d3e4f5a6b';
const SECRET = 'relation "recipes" does not exist at line 42';
const thrown = Object.assign(new Error(SECRET), { digest: '1234567890' });
const noop = () => {};

/** Every element in a tree, without rendering components. */
function elementsIn(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap(elementsIn);
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [node, ...elementsIn(node.props.children as ReactNode)];
}

beforeEach(() => {
  path.current = '/';
});

describe('the error page in the signed-in app', () => {
  it('sits in the (app) group, whose layout draws the shell around it', () => {
    const group = join(__dirname, '../app/(app)');
    expect(existsSync(join(group, 'error.tsx'))).toBe(true);
    expect(readFileSync(join(group, 'layout.tsx'), 'utf8')).toContain('<AppShell');
  });

  it('renders inside the shell, below the bar, and draws no bar itself', () => {
    path.current = '/recipes';
    const markup = renderToStaticMarkup(
      <AppLayout title={null} action={null}>
        <AppError error={thrown} retry={noop} />
      </AppLayout>,
    );
    expect(markup.match(/class="app-bar"/g)).toHaveLength(1);
    expect(markup.indexOf('app-bar')).toBeLessThan(markup.indexOf('<main'));
    expect(markup).toContain(ERROR_LINE);
  });

  // Where the bar holds the page's fixed title as its `h1`, the page adds
  // none. Elsewhere the sentence is the page's `h1`.
  it.each([
    ['/', 1],
    ['/recipes', 0],
    ['/settings/members', 0],
    [`/recipes/${ID}`, 1],
    ['/nowhere', 1],
  ])('at %s draws %i h1 of its own', (route, count) => {
    path.current = route;
    const markup = renderToStaticMarkup(<AppError error={thrown} retry={noop} />);
    expect(markup.match(/<h1[ >]/g) ?? []).toHaveLength(count);
    expect(markup.match(/<main[ >]/g)).toHaveLength(1);
    expect(markup).toContain(ERROR_LINE);
  });
});

describe.each([
  ['the signed-in app', (error: unknown) => <AppError error={error} retry={noop} />],
  ['the root', (error: unknown) => <GlobalError error={error} retry={noop} />],
])('the error page for %s', (_label, render) => {
  it.each([
    ['an Error', thrown],
    ['a string', SECRET],
    ['an object', { message: SECRET, digest: 'abc' }],
  ])('never shows what was thrown, for %s', (_kind, error) => {
    const markup = renderToStaticMarkup(render(error));
    expect(markup).not.toContain('does not exist');
    expect(markup).not.toContain('line 42');
    expect(markup).not.toContain('1234567890');
  });

  it('offers Try again and a link to Recipes, with plain labels', () => {
    const markup = renderToStaticMarkup(render(thrown));
    expect(markup).toMatch(/<button [^>]*type="button"[^>]*>Try again<\/button>/);
    expect(markup).toMatch(/<a [^>]*href="\/recipes"[^>]*>Recipes<\/a>/);
  });
});

describe('the global error page', () => {
  it('draws its own document, the bar with the name, and one h1', () => {
    const markup = renderToStaticMarkup(<GlobalError error={thrown} retry={noop} />);
    expect(markup).toMatch(/^<html lang="en">.*<body>/);
    expect(markup).toContain('class="app-bar"');
    expect(markup).toContain('Beryl</span>');
    expect(markup.match(/<h1[ >]/g)).toHaveLength(1);
    expect(markup).toContain(`<h1>${ERROR_LINE}</h1>`);
  });
});

describe('Try again', () => {
  it.each([true, false])('calls the retry it is given (heading %s)', (heading) => {
    const retry = vi.fn();
    const button = elementsIn(ErrorContent({ onRetry: retry, heading })).find(
      (element) => element.type === 'button',
    );
    if (!button) throw new Error('no button');
    expect(retry).not.toHaveBeenCalled();
    (button.props.onClick as () => void)();
    expect(retry).toHaveBeenCalledTimes(1);
  });
});

describe('the digest', () => {
  it.each([
    [thrown, '1234567890'],
    [{ digest: 'abc' }, 'abc'],
    [{ digest: '' }, undefined],
    [{ digest: 7 }, undefined],
    [new Error(SECRET), undefined],
    [SECRET, undefined],
    [null, undefined],
  ])('of %o is %s', (error, digest) => {
    expect(digestOf(error)).toBe(digest);
  });

  it.each([
    [thrown, 1],
    [new Error(SECRET), 0],
  ])('is the only thing logged', (error, calls) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    logDigest(error);
    expect(log).toHaveBeenCalledTimes(calls);
    for (const args of log.mock.calls) expect(args.join(' ')).not.toContain('does not exist');
    log.mockRestore();
  });
});

describe('the cook on the error page', () => {
  it.each([true, false])('is the worried pose, with heading %s', (heading) => {
    const page = ErrorContent({ onRetry: noop, heading }) as ReactElement<{
      lead: ReactElement<{ pose: string }>;
    }>;
    expect(page.props.lead.props.pose).toBe('worried');
  });
});
