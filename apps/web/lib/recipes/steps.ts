// Steps are typed one per line. These helpers turn the text into the
// `steps` array and back. Pure.

// A leading number the person pasted in, such as "1.", "2)", or "Step 3:".
// The page numbers steps itself, so keeping it would number them twice.
const LEADING_NUMBER = /^(?:step\s+)?\d{1,2}\s*[.):]\s+/i;

/**
 * Split typed text into steps. Each non-blank line is one step. Blank lines
 * are dropped and extra spaces are trimmed. A leading step number is removed.
 */
export function splitSteps(text: string): string[] {
  const steps: string[] = [];
  for (const line of text.split(/\r\n|\r|\n/)) {
    const step = line.trim().replace(LEADING_NUMBER, '').trim();
    if (step !== '') steps.push(step);
  }
  return steps;
}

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
