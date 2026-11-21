import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import AppNotFound from '../app/(app)/not-found';
import RootNotFound from '../app/not-found';
import { barTitleFor, resolveBarTitle } from '../lib/nav/bar-title';
import { pathSegments } from '../lib/nav/route-match';
import { NOT_FOUND_TITLE } from './not-found-content';

const ID = '3f2b8c1e-5d4a-4e7b-9a60-1c2d3e4f5a6b';

describe.each([
  ['the signed-in app', AppNotFound],
  ['the root', RootNotFound],
])('the not-found page for %s', (_label, Component) => {
  const markup = renderToStaticMarkup(<Component />);

  it('has exactly one h1, with the title', () => {
    expect(markup.match(/<h1[ >]/g)).toHaveLength(1);
    expect(markup).toContain(`<h1>${NOT_FOUND_TITLE}</h1>`);
  });

  it('links to Recipes and home, with plain labels', () => {
    expect(markup).toMatch(/<a [^>]*href="\/recipes"[^>]*>Recipes<\/a>/);
    expect(markup).toMatch(/<a [^>]*href="\/"[^>]*>Home<\/a>/);
  });

  it('is one main landmark with one short line of text', () => {
    expect(markup.match(/<main[ >]/g)).toHaveLength(1);
    expect(markup.match(/<p>/g)).toHaveLength(1);
  });
});

describe('the bar on the not-found page', () => {
  it.each(['/nowhere', '/nowhere/deeper', '/recipes/not-an-id', '/settings/other'])(
    'draws no title for the unknown address %s, so the page has the only h1',
    (route) => {
      expect(barTitleFor(pathSegments(route))).toBeNull();
    },
  );

  it.each([`/recipes/${ID}`, `/recipes/${ID}/edit`])(
    'draws plain text, not a heading, for a missing recipe at %s',
    async (route) => {
      const title = barTitleFor(pathSegments(route));
      if (title === null) throw new Error('no title');
      const shown = await resolveBarTitle(title, 'editor', () => Promise.resolve(false));
      expect(shown.heading).toBe(false);
    },
  );
});

describe.each([
  ['the signed-in app', AppNotFound],
  ['the root', RootNotFound],
])('the cook on the not-found page for %s', (_label, Component) => {
  it('is the worried pose', () => {
    const tree = Component() as ReactElement<{ children: unknown }>;
    const page = (
      Array.isArray(tree.props.children) ? tree.props.children[1] : tree
    ) as ReactElement<{
      lead: ReactElement<{ pose: string }>;
    }>;
    expect(page.props.lead.props.pose).toBe('worried');
  });
});
