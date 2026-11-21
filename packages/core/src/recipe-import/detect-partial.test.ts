import { describe, expect, it } from 'vitest';
import { detectPartialRecipe, type PartialSignal } from './detect-partial';
import { extractRecipeFromHtml } from './extract';

const URL_ = 'https://recipes.example/stew/';

function page(options: { ld?: object; body?: string } = {}): string {
  const ld = options.ld
    ? `<script type="application/ld+json">${JSON.stringify(options.ld)}</script>`
    : '';
  return `<html><head>${ld}</head><body>${options.body ?? ''}</body></html>`;
}

const recipe = (extra: object = {}, steps: unknown = ['Stir.', 'Serve.']) => ({
  '@type': 'Recipe',
  name: 'Stew',
  recipeIngredient: ['1 onion', '2 carrots', '1 cup stock'],
  recipeInstructions: steps,
  ...extra,
});

const detect = (html: string) => detectPartialRecipe(html, extractRecipeFromHtml(html, URL_));

interface Case {
  name: string;
  html: string;
  partial: boolean;
  signals: PartialSignal[];
}

const cases: Case[] = [
  {
    name: 'a full recipe',
    html: page({ ld: recipe(), body: '<p>Subscribe to our newsletter.</p>' }),
    partial: false,
    signals: [],
  },
  {
    name: 'a full recipe with sign-in wording elsewhere',
    html: page({ ld: recipe(), body: '<p>Sign in to read comments. Members only forum.</p>' }),
    partial: false,
    signals: [],
  },
  {
    name: 'isAccessibleForFree false on the recipe',
    html: page({ ld: recipe({ isAccessibleForFree: false }) }),
    partial: true,
    signals: ['not-free'],
  },
  {
    name: 'isAccessibleForFree as the string "False" on the recipe',
    html: page({ ld: recipe({ isAccessibleForFree: 'False' }) }),
    partial: true,
    signals: ['not-free'],
  },
  {
    name: 'isAccessibleForFree true',
    html: page({ ld: recipe({ isAccessibleForFree: true }) }),
    partial: false,
    signals: [],
  },
  {
    name: 'isAccessibleForFree false on the page node in a graph',
    html: page({
      ld: { '@graph': [{ '@type': 'WebPage', isAccessibleForFree: false }, recipe()] },
    }),
    partial: true,
    signals: ['not-free'],
  },
  {
    name: 'isAccessibleForFree false on a hasPart with a cssSelector',
    html: page({
      ld: {
        '@graph': [
          recipe(),
          {
            '@type': 'WebPage',
            hasPart: {
              '@type': 'WebPageElement',
              isAccessibleForFree: false,
              cssSelector: '.body',
            },
          },
        ],
      },
    }),
    partial: true,
    signals: ['not-free'],
  },
  {
    name: 'isAccessibleForFree false on an unrelated node',
    html: page({ ld: { '@graph': [recipe(), { '@type': 'Course', isAccessibleForFree: false }] } }),
    partial: false,
    signals: [],
  },
  {
    name: 'no steps and paid subscribers wording',
    html: page({ ld: recipe({}, []), body: '<p>This recipe is for paid subscribers.</p>' }),
    partial: true,
    signals: ['paywall-wording'],
  },
  {
    name: 'one step and loose subscribe wording',
    html: page({ ld: recipe({}, ['Stir.']), body: '<button>Subscribe</button>' }),
    partial: true,
    signals: ['paywall-wording'],
  },
  {
    name: 'no steps and only a newsletter box',
    html: page({ ld: recipe({}, []), body: '<p>Subscribe to our newsletter for more.</p>' }),
    partial: false,
    signals: [],
  },
  {
    name: 'no steps and no wording',
    html: page({ ld: recipe({}, []), body: '<p>Enjoy.</p>' }),
    partial: false,
    signals: [],
  },
  {
    name: 'wording that sits only in a script',
    html: page({ ld: recipe({}, []), body: '<script>var a = "members only";</script>' }),
    partial: false,
    signals: [],
  },
  {
    name: 'a preview marker on a recipe with steps',
    html: page({ ld: recipe(), body: '<p class="note">This is a preview of the recipe.</p>' }),
    partial: true,
    signals: ['preview-marker'],
  },
  {
    name: 'continue reading with no steps',
    html: page({ ld: recipe({}, []), body: '<a href="#">Continue reading</a>' }),
    partial: true,
    signals: ['preview-marker'],
  },
  {
    name: 'continue reading on a recipe with steps',
    html: page({ ld: recipe(), body: '<a href="#">Continue reading</a>' }),
    partial: false,
    signals: [],
  },
  {
    name: 'several signals together',
    html: page({
      ld: recipe({ isAccessibleForFree: false }, []),
      body: '<p>Members only. This is a preview.</p>',
    }),
    partial: true,
    signals: ['not-free', 'paywall-wording', 'preview-marker'],
  },
  {
    name: 'no recipe, paywall wording',
    html: page({ body: '<h1>Stew</h1><p>Subscribe to continue reading.</p>' }),
    partial: true,
    signals: ['paywall-wording'],
  },
  {
    name: 'no recipe, only a newsletter box',
    html: page({ body: '<p>Subscribe to our newsletter.</p>' }),
    partial: false,
    signals: [],
  },
  {
    name: 'no recipe, only continue reading',
    html: page({ body: '<a href="#">Continue reading</a>' }),
    partial: false,
    signals: [],
  },
  {
    name: 'no recipe, not free marker on the page',
    html: page({ ld: { '@type': 'Article', isAccessibleForFree: false } }),
    partial: true,
    signals: ['not-free'],
  },
  { name: 'an empty page', html: '', partial: false, signals: [] },
  {
    name: 'an unclosed script',
    html: '<script>members only <script>paid subscribers',
    partial: false,
    signals: [],
  },
];

describe('detectPartialRecipe', () => {
  it.each(cases)('$name', ({ html, partial, signals }) => {
    expect(detect(html)).toEqual({ partial, signals });
  });
});
