// Steps are typed one per line. These helpers turn the text into the
// `steps` array and back. Pure.

import { splitSteps } from '@beryl/core';

// The rule for splitting lives in @beryl/core, so the Paprika import shares it.
export { splitSteps };

/**
 * Join steps into editable text, one per line. A stored step that holds a
 * line break (for example from an import) is folded onto one line, so it
 * stays one step when the text is split again.
 */
export function joinSteps(steps: readonly string[]): string {
  return steps
    .map((step) => step.replace(/\s*(?:\r\n|\r|\n)\s*/g, ' ').trim())
    .filter((step) => step !== '')
    .join('\n');
}
