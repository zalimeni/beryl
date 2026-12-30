// "Add from a link" with an Instagram post: the caption is read as the export
// import reads it (../../instagram/run.ts), and the answer has the shape of a
// link import. Pure apart from the injected network.

import {
  fetchRecipePage,
  instagramPostUrlVariants,
  plainTextToMarkdown,
  recipeMayBeInImages,
  type FetchDeps,
  type InstagramPostLink,
} from '@beryl/core';
import {
  captionFormValues,
  linkedFormValues,
  readPost,
  type PostOutcome,
} from '../../instagram/run';
import type { ImportOutcome } from './import-recipe';
import { describePostFailure, type PostFailReason } from './messages';

/** Reasons where the post was never read, so there is nothing to add by hand from. */
const NOT_READ = new Set([
  'blocked',
  'timeout',
  'too-large',
  'not-html',
  'too-many-redirects',
  'unreachable',
  'invalid-url',
]);

function failure(
  link: InstagramPostLink,
  sharedUrl: string,
  outcome: Extract<PostOutcome, { kind: 'no-recipe' | 'failed' }>,
): ImportOutcome {
  let reason: PostFailReason = 'no-recipe';
  if (outcome.kind === 'failed') reason = outcome.reason;
  else if (outcome.byMessage === true) reason = 'recipe-by-message';
  if (recipeMayBeInImages(reason, sharedUrl)) reason = 'recipe-in-images';
  return {
    ok: false,
    message: describePostFailure(reason),
    reason,
    noRecipe: !NOT_READ.has(reason) && !reason.startsWith('http-'),
    post: { url: link.url, caption: outcome.caption },
  };
}

/** A share link that ended on the sign-in page, which named no post. */
export function shareBehindLogin(typedUrl: string): ImportOutcome {
  const url = new URL(typedUrl);
  url.search = '';
  url.hash = '';
  return {
    ok: false,
    message: describePostFailure('login-wall'),
    reason: 'login-wall',
    noRecipe: true,
    post: { url: url.href },
  };
}

/** Read one post. `sharedUrl` is the address as given, with its query. */
export async function importInstagramPost(
  link: InstagramPostLink,
  sharedUrl: string,
  deps: FetchDeps,
  importLinked: (url: string) => Promise<ImportOutcome>,
): Promise<ImportOutcome> {
  const outcome = await readPost(link, {
    fetchPage: (url) => fetchRecipePage(url, deps),
    importLinked,
  });
  if (outcome.kind === 'no-recipe' || outcome.kind === 'failed') {
    return failure(link, sharedUrl, outcome);
  }
  const source = plainTextToMarkdown(outcome.caption).markdown;
  const variants = instagramPostUrlVariants(link);
  if (outcome.kind === 'linked') {
    const page = outcome.outcome;
    return {
      ...page,
      values: linkedFormValues(page.values, link.url),
      lookupUrls: [...variants, ...page.lookupUrls],
      source,
    };
  }
  return {
    ok: true,
    values: captionFormValues(outcome.recipe, link.url, outcome.author),
    warnings: [],
    partial: false,
    host: 'instagram.com',
    lookupUrls: variants,
    imageUrl: null,
    source,
  };
}
