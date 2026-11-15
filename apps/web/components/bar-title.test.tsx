import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BarTitle } from './bar-title';

const css = readFileSync(join(__dirname, 'app-bar.css'), 'utf8');

/** The declarations of the first rule whose selector is exactly `selector`. */
function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`));
  if (!match) throw new Error(`no rule for ${selector}`);
  return match[1] as string;
}

describe('BarTitle', () => {
  it.each([
    [
      'a fixed title is the h1',
      { text: 'Recipes', heading: true },
      '<h1 class="app-bar-title">Recipes</h1>',
    ],
    [
      'a data title shows plain text, not a heading',
      { text: 'Recipe', heading: false },
      '<p class="app-bar-title">Recipe</p>',
    ],
  ])('%s', (_label, title, expected) => {
    expect(renderToStaticMarkup(<BarTitle title={title} />)).toBe(expected);
  });

  it('draws at most one heading, and none for plain text', () => {
    const heading = renderToStaticMarkup(<BarTitle title={{ text: 'Plan', heading: true }} />);
    const plain = renderToStaticMarkup(<BarTitle title={{ text: 'Recipe', heading: false }} />);
    expect(heading.match(/<h\d/g)).toHaveLength(1);
    expect(plain.match(/<h\d/g)).toBeNull();
  });

  it.each(['overflow: hidden', 'text-overflow: ellipsis', 'white-space: nowrap'])(
    'cuts a long title on one line: the title class has %s',
    (declaration) => {
      expect(rule('.app-bar-title')).toContain(declaration);
    },
  );

  it('lets the title slot shrink, so the action is never pushed off the screen', () => {
    expect(rule('.app-bar-title-slot')).toMatch(/min-width:\s*0/);
    expect(rule('.app-bar-title-slot')).toMatch(/flex:\s*1 1 0/);
    expect(rule('.app-bar-action')).toMatch(/flex:\s*none/);
    expect(rule('.app-bar-brand')).toMatch(/flex:\s*none/);
  });
});
