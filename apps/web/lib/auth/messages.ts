// Plain messages for auth and member errors. Pure, so it is unit tested.
//
// Sign-in messages never say whether an account exists. The one exception
// is the Google "no account" notice: the person has just proved to Google
// that they own the email, so telling them it has no account reveals
// nothing to anyone else.

/** A message to show, and whether the error was one we expect. */
export type Described = { readonly message: string; readonly expected: boolean };

// ---------------------------------------------------------------------
// Member management
// ---------------------------------------------------------------------

// Exact messages raised by the database. See the migrations.
const DB_MESSAGES: Readonly<Record<string, string>> = {
  'cannot remove or demote the last admin':
    'You cannot remove or demote the last admin. Make another member an admin first.',
  'only admins can add members': 'Only admins can add members.',
  'no account has that email':
    'No account has that email. Create the account in the Supabase dashboard first, then add it here.',
  'that account has not confirmed its email':
    'That account has not confirmed its email. Confirm it in the Supabase dashboard, then try again.',
  'that account is already a member':
    'That account is already a member. Change its role in the list instead.',
  'anonymous accounts cannot be members': 'That is an anonymous account. It cannot be a member.',
  'more than one account has that email':
    'More than one account has that email. Remove the extra one in the Supabase dashboard.',
  'enter an email address': 'Enter an email address.',
  'choose a role': 'Choose a role.',
};

const PERMISSION_DENIED = '42501';
const CHECK_VIOLATION = '23514';

/** Map a database error from a members action to a plain message. */
export function describeMemberError(error: {
  readonly code?: string;
  readonly message: string;
}): Described {
  const known = DB_MESSAGES[error.message];
  if (known !== undefined) {
    return { message: known, expected: true };
  }
  if (error.code === PERMISSION_DENIED) {
    return { message: 'You do not have permission to do that.', expected: true };
  }
  if (error.code === CHECK_VIOLATION) {
    return { message: 'Enter a name of up to 80 characters.', expected: true };
  }
  return { message: 'Something went wrong. Try again.', expected: false };
}
