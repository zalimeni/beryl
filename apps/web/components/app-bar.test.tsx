import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AppBar } from './app-bar';

const read = (path: string) => readFileSync(join(__dirname, path), 'utf8');

/** The declarations of the first rule whose selector is exactly `selector`. */
function rule(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`));
  if (!match) throw new Error(`no rule for ${selector}`);
  return match[1] as string;
}

describe('AppBar markup', () => {
  const full = renderToStaticMarkup(
    <AppBar title={<i id="t" />} nav={<nav id="n" />} action={<a id="a" />} />,
  );

  it('puts the mark first, then the title, the links, and the action', () => {
    const order = ['app-bar-brand', 'id="t"', 'id="n"', 'id="a"'].map((part) => full.indexOf(part));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('links the mark to home with the name "Beryl, home"', () => {
    expect(full).toMatch(
      /<a [^>]*href="\/"[^>]*aria-label="Beryl, home"|<a [^>]*aria-label="Beryl, home"[^>]*href="\/"/,
    );
  });

  it('does not show the name as text in the signed-in bar', () => {
    expect(full).not.toMatch(/>Beryl</);
    expect(full).not.toContain('app-bar-name');
  });

  it('shows the name as text beside the mark when asked, for the pages outside the shell', () => {
    const outside = renderToStaticMarkup(<AppBar showName />);
    expect(outside).toContain('<span class="app-bar-name">Beryl</span>');
    expect(outside.indexOf('logo-mark')).toBeLessThan(outside.indexOf('app-bar-name'));
    expect(outside).toContain('aria-label="Beryl, home"');
  });

  it('has no heading of its own, so a page with no title draws no h1 in the bar', () => {
    expect(renderToStaticMarkup(<AppBar showName />)).not.toMatch(/<h\d/);
  });
});

describe('the app bar stays at the top', () => {
  const css = read('app-bar.css');
  const bar = rule(css, '.app-bar');

  it('is sticky at the top, over the page, under the tab bar', () => {
    expect(bar).toMatch(/position:\s*sticky/);
    expect(bar).toMatch(/top:\s*0/);
    const barLayer = Number(/z-index:\s*(\d+)/.exec(bar)?.[1]);
    const tabLayer = Number(/z-index:\s*(\d+)/.exec(rule(css, '.main-nav'))?.[1]);
    expect(barLayer).toBeGreaterThan(1); // The sticky form buttons are at 1.
    expect(barLayer).toBeLessThan(tabLayer);
  });

  it('keeps the safe area and an opaque band', () => {
    expect(bar).toContain('env(safe-area-inset-top)');
    expect(bar).toMatch(/background:\s*var\(--band\)/);
  });

  it('is not a scroll container, so sticky works', () => {
    for (const file of ['../app/globals.css', 'ui/ui.css']) {
      expect(rule(read(file), file.endsWith('globals.css') ? 'body' : '.page')).not.toMatch(
        /overflow/,
      );
    }
  });

  it('keeps anchor targets clear of the bar', () => {
    const globals = read('../app/globals.css');
    expect(rule(globals, 'html')).toMatch(/scroll-padding-top:\s*calc\(var\(--app-bar-offset\)/);
    const tokens = read('../app/tokens.css');
    expect(tokens).toMatch(
      /--app-bar-offset:\s*calc\([^;]*--app-bar-height[^;]*safe-area-inset-top/,
    );
  });
});
