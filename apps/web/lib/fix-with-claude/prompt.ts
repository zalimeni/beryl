// The prompt behind "Fix with Claude", and the link that opens Claude. Pure.
//
// No recipe content goes in the prompt: Claude reads the lines through the
// Beryl connector. The app makes no AI calls. It only hands the person a
// prompt to use with their own Claude subscription.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Whether the claude.ai prefill link (`/new?q=`) is used. It is off because
 * Anthropic's help pages document prefill links only for the desktop app
 * (`claude://claude.ai/new?q=`) and for Claude Code, not for a chat opened
 * from a web link on a phone (checked 29 Nov 2026). While it is off, the
 * prompt is copied to the clipboard and the link only opens Claude. Turn it
 * on after trying it on an iPhone.
 */
export const PREFILL_LINK_ENABLED = false;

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
