// Plain messages for a Paprika import. Pure. None of them repeat anything
// from the file.

/** Why a file or an entry could not be read. */
export const READ_FAILURES = [
  'not-paprika',
  'file-too-large',
  'too-many-recipes',
  'no-recipes',
  'corrupt',
  'unsupported',
  'encrypted',
  'entry-too-large',
  'ratio',
  'too-deep',
  'not-recipe',
  'total-too-large',
  'browser',
] as const;
export type ReadFailure = (typeof READ_FAILURES)[number];

export function isReadFailure(value: unknown): value is ReadFailure {
  return typeof value === 'string' && (READ_FAILURES as readonly string[]).includes(value);
}

const MESSAGES: Readonly<Record<ReadFailure, string>> = {
  'not-paprika':
    'That file does not look like a Paprika export. Choose a file that ends in .paprikarecipes.',
  'file-too-large': 'That file is too large to import. Export fewer recipes at a time.',
  'too-many-recipes': 'That file has too many recipes. Export fewer recipes at a time.',
  'no-recipes': 'That file has no recipes in it.',
  corrupt: 'The file is damaged, or is not a Paprika export.',
  unsupported: 'The file uses a zip feature we do not read.',
  encrypted: 'The file is protected with a password. We cannot read it.',
  'entry-too-large': 'A recipe in the file is too large to read.',
  ratio: 'A recipe in the file unpacks to far more data than it should. It was not read.',
  'too-deep': 'A recipe in the file is built in a way we do not read.',
  'not-recipe': 'An entry in the file is not a recipe.',
  'total-too-large':
    'The file holds too much data to read in one go. Export fewer recipes at a time.',
  browser:
    'This browser cannot unpack the file. Update it, or use a current version of Safari, Chrome, Edge, or Firefox.',
};

export function describeReadFailure(failure: ReadFailure): string {
  return MESSAGES[failure];
}

/** The same code as a short reason for the needs-attention list. */
export function readFailureReason(failure: ReadFailure): string {
  return `file-${failure}`;
}
