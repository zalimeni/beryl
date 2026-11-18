// Steps are typed one per line. These helpers turn the text into the
// `steps` array and back. Pure.

import { splitSteps } from '@beryl/core';

// The rule for splitting lives in @beryl/core, so the Paprika import shares it.
export { splitSteps };

// Each run of white space that holds a line break becomes one space. `\s+`
// matches a run once, so the work is linear; `\s*(?:\r\n|\r|\n)\s*` was
// quadratic on a long run of spaces.
function foldLineBreaks(step: string): string {
  return step.replace(/\s+/g, (run) => (/[\r\n]/.test(run) ? ' ' : run)).trim();
}

/**
 * Join steps into editable text, one per line. A stored step that holds a
 * line break (for example from an import) is folded onto one line, so it
 * stays one step when the text is split again.
 */
export function joinSteps(steps: readonly string[]): string {
  return steps
    .map(foldLineBreaks)
    .filter((step) => step !== '')
    .join('\n');
}
