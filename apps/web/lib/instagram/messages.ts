// Plain text for the Instagram import report. Pure. None of it repeats
// caption text.

import type { FailReason } from './run';

const REASONS: Readonly<Record<Exclude<FailReason, `http-${number}`>, string>> = {
  blocked: 'The link was blocked.',
  timeout: 'Instagram took too long to answer.',
  'too-large': 'The page was too large to read.',
  'not-html': 'Instagram did not send a web page.',
  'too-many-redirects': 'Instagram sent the request round too many times.',
  unreachable: 'We could not reach Instagram.',
  'invalid-url': 'The link is not a post link.',
  'login-wall': 'Instagram asked for a sign-in, so the caption could not be read.',
  'no-caption': 'The page had no caption we could read.',
  'recipe-not-parsed':
    'The caption mentions a recipe, but we found no ingredient list or recipe link. Import the blog link by hand with "Add from a link".',
  'several-links':
    'The caption has more than one link, so we could not tell which holds the recipe. Import the blog link by hand with "Add from a link".',
  'linked-page-failed':
    'The caption links to a page we could not read. Import the blog link by hand with "Add from a link".',
  'linked-page-no-recipe':
    'The caption links to a page with no recipe we could read. Import the blog link by hand with "Add from a link".',
  'recipe-by-message': 'The post offers the recipe by message only.',
  'invalid-recipe': 'The recipe in the caption did not pass the editor checks.',
  'save-failed': 'The recipe could not be saved.',
  'replace-failed': 'The saved recipe could not be replaced, so it is as it was.',
};

/** Why a post failed, in a short plain sentence. */
export function describeFailReason(reason: FailReason): string {
  if (reason.startsWith('http-')) {
    return `Instagram answered with an error (${reason.slice('http-'.length)}).`;
  }
  return REASONS[reason as keyof typeof REASONS];
}

/** The line that says the run stopped before the end, with where to start next. */
export function carryOnText(nextStart: number, total: number): string {
  return `We stopped at post ${nextStart} of ${total}. Choose the file again and press Import posts to carry on from post ${nextStart + 1}.`;
}
