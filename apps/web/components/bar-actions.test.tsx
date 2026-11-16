import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { BarAction } from '../lib/nav/bar-actions';
import { BarActions } from './bar-actions';

const add: BarAction = {
  label: 'Add recipe',
  href: '/recipes/new',
  secondary: null,
  recipeId: null,
};

const withImport: BarAction = {
  ...add,
  secondary: { label: 'Import from web', href: '/import', icon: 'import' },
};

const links = (html: string) => html.match(/<a /g) ?? [];

describe('BarActions', () => {
  it('draws nothing for a page with no action', () => {
    expect(renderToStaticMarkup(<BarActions action={null} />)).toBe('');
  });

  it('draws the primary action alone as one primary link', () => {
    const html = renderToStaticMarkup(<BarActions action={add} />);
    expect(links(html)).toHaveLength(1);
    expect(html).toContain('class="btn btn-primary btn-bar"');
    expect(html).toContain('href="/recipes/new"');
    expect(html).toContain('>Add recipe</a>');
  });

  it('draws the secondary action first, so the primary one is at the far right', () => {
    const html = renderToStaticMarkup(<BarActions action={withImport} />);
    expect(links(html)).toHaveLength(2);
    expect(html.indexOf('href="/import"')).toBeLessThan(html.indexOf('href="/recipes/new"'));
    expect(html.match(/btn-primary/g)).toHaveLength(1);
    expect(html).toContain('class="btn btn-secondary btn-bar btn-bar-secondary"');
    expect(html).toContain('title="Import from web"');
  });

  it('keeps the label in the markup as the name, and hides the picture', () => {
    const html = renderToStaticMarkup(<BarActions action={withImport} />);
    expect(html).toContain('<span class="btn-bar-label">Import from web</span>');
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain('aria-label');
  });
});

describe('the secondary bar button styles', () => {
  const css = readFileSync(join(__dirname, 'ui/ui.css'), 'utf8');

  it('keeps the 44px target when it is a picture alone', () => {
    const rule = css.match(/\n\.btn-bar-secondary\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toContain('min-width: var(--tap-min)');
  });

  it('hides the label from sight without removing it from the page', () => {
    const rule = css.match(/\n\.btn-bar-secondary > \.btn-bar-label\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toContain('clip-path: inset(50%)');
    expect(rule).not.toContain('display: none');
  });
});
