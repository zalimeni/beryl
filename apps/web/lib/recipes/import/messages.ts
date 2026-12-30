// Plain messages for import failures. Pure. None of them repeat what the
// person typed or anything from the fetched page.

import type { FetchFailure } from '@beryl/core';
import { describeFailReason } from '../../instagram/messages';
import type { FailReason } from '../../instagram/run';

export const NO_RECIPE_MESSAGE = 'This page has no recipe data we can read.';

export const PAYWALLED_MESSAGE =
  'This recipe is behind a paywall, so we cannot read it. Add it by hand, or use a page that shows the whole recipe.';

/** The flag on a recipe saved from a page that showed only a preview. */
export const PARTIAL_FLAG = 'This recipe may be incomplete: the site shows only a preview.';

/** The reason code for a page behind a paywall that gave no recipe. */
export const PAYWALLED_REASON = 'paywalled';

/** Shown with every import, because sites do not split hands-on time from waiting time. */
export const TIMES_REMINDER =
  'Check the times. Web pages do not say which time is hands-on. Active minutes is prep plus cook time, or the total time when that is all the page gives. Unattended minutes is left empty.';

const INVALID_URL_MESSAGES = {
  'invalid-url':
    'That does not look like a web address. Paste the full address of the recipe page.',
  'bad-scheme': 'The web address must start with https:// or http://.',
  credentials: 'Remove the user name and password from the web address.',
  'bad-port': 'Use a web address without a port number.',
} as const;

function httpErrorMessage(status: number): string {
  if (status === 404 || status === 410) {
    return `The page was not found (error ${status}). Check the web address.`;
  }
  if (status === 401 || status === 403) {
    return `The site would not let us read that page (error ${status}).`;
  }
  if (status === 429)
    return 'The site says there were too many requests (error 429). Try again later.';
  if (status >= 500) return `The site had a problem (error ${status}). Try again later.`;
  return `The site answered with an error (error ${status}).`;
}

/** One short sentence for a failed fetch. */
export function describeFetchFailure(failure: FetchFailure): string {
  switch (failure.kind) {
    case 'invalid-url':
      return INVALID_URL_MESSAGES[failure.detail];
    case 'blocked':
      return 'We cannot read pages at that address. Use the public web address of a recipe page.';
    case 'timeout':
      return 'The page took too long to answer. Try again, or add the recipe by hand.';
    case 'too-large':
      return 'That page is too large to read.';
    case 'not-html':
      return 'That address is not a web page. Use the address of a recipe page.';
    case 'http-error':
      return httpErrorMessage(failure.status);
    case 'too-many-redirects':
      return 'That address sent us around too many times. Try the final address of the page.';
    case 'unreachable':
      return 'We could not reach that site. Check the web address and try again.';
  }
}

/** Why an Instagram post gave no recipe: the export import's reasons, and two more. */
export type PostFailReason = FailReason | 'no-recipe' | 'recipe-in-images';

const POST_MESSAGES: Partial<Record<PostFailReason, string>> = {
  'no-recipe': 'The caption has no recipe we could read.',
  'recipe-not-parsed': 'The caption mentions a recipe, but we could not read one.',
  'recipe-in-images': 'The recipe may be in the pictures. Open the post to copy it in.',
};

/** One short sentence for a post with no recipe, on the form and on its To fix item. */
export function describePostFailure(reason: PostFailReason): string {
  return POST_MESSAGES[reason] ?? describeFailReason(reason as FailReason);
}
