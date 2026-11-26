// GENERATED from packages/core/src/recipe-import/split-steps.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// Steps are typed or pasted one per line. This is the one rule for turning
// that text into a list of steps. The recipe editor and the Paprika import
// both use it, so a pasted recipe and an imported one split the same way.

// A leading number the person pasted in, such as "1.", "2)", "10 -", or "Step 3:".
// The page numbers steps itself, so keeping it would number them twice.
// A marker needs punctuation and text after it, so "2 cups water" and a
// bare "Step 3:" stay as typed.
const LEADING_NUMBER = /^(?:step\s*)?\d{1,2}\s*[.):-]\s+/i;

/**
 * Split text into steps. Each non-blank line is one step. Blank lines are
 * dropped and extra spaces are trimmed. A leading step number is removed.
 */
export function splitSteps(text: string): string[] {
  const steps: string[] = [];
  for (const line of text.split(/\r\n|\r|\n/)) {
    const step = line.trim().replace(LEADING_NUMBER, '').trim();
    if (step !== '') steps.push(step);
  }
  return steps;
}
