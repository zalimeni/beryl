// The prompt behind "Fix with Claude", and the link that opens Claude. Pure.
//
// No recipe content goes in the prompt: Claude reads the lines through the
// Beryl connector. The app makes no AI calls. It only hands the person a
// prompt to use with their own Claude subscription.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Whether the claude.ai prefill link (`/new?q=`) is used. The owner tried
 * `https://claude.ai/new?q=hello` on an iPhone on 29 Nov 2026 and Claude
 * opened with the text filled in. Copying the prompt stays as a second action.
 */
export const PREFILL_LINK_ENABLED = true;

export const CLAUDE_NEW_URL = 'https://claude.ai/new';

/** The link that opens Claude: with the prompt filled in when the prefill link is on. */
export function claudeLink(prompt: string, prefill: boolean = PREFILL_LINK_ENABLED): string {
  return prefill ? `${CLAUDE_NEW_URL}?q=${encodeURIComponent(prompt)}` : CLAUDE_NEW_URL;
}

/**
 * The prompt for the whole To fix list (`recipeId` null) or for one recipe.
 * Throws for a recipe id that is not a UUID, so nothing odd reaches a prompt.
 */
export function buildFixPrompt(recipeId: string | null): string {
  if (recipeId !== null && !UUID.test(recipeId)) throw new Error('recipe id is not a UUID');
  const which =
    recipeId === null
      ? 'Get the open To fix lines with get_fix_queue (all of them, page by page).'
      : `Get the open To fix lines of recipe ${recipeId} with get_fix_queue.`;
  return [
    'Use the Beryl connector.',
    which,
    'For each line, propose a reading as amount, unit, ingredient and note, following the examples in the fix_lines tool description.',
    'Show them in a table.',
    'Wait for my OK, then save them with fix_lines.',
  ].join(' ');
}
