// Plain messages for auth and member errors. Pure, so it is unit tested.
//
// Sign-in messages never say whether an account exists. The one exception
// is the Google "no account" notice: the person has just proved to Google
// that they own the email, so telling them it has no account reveals
// nothing to anyone else.

/** A message to show, and whether the error was one we expect. */
export type Described = { readonly message: string; readonly expected: boolean };

// ---------------------------------------------------------------------
// Notices on the sign-in page, chosen by the `error` query parameter
// ---------------------------------------------------------------------

const SIGN_IN_NOTICES = {
  'no-account':
    'That Google account has no Beryl account. Ask the person who runs Beryl to create one for its email, then try again.',
  disabled: 'That way of signing in is turned off. Sign in another way.',
  google: 'Google sign-in did not finish. Try again, or sign in another way.',
} as const;

export type SignInNotice = keyof typeof SIGN_IN_NOTICES;

export function isSignInNotice(value: unknown): value is SignInNotice {
  return typeof value === 'string' && Object.hasOwn(SIGN_IN_NOTICES, value);
}

/** The text for an `error` query value, or null. Never echoes the value. */
export function signInNoticeText(raw: unknown): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return isSignInNotice(value) ? SIGN_IN_NOTICES[value] : null;
}

// ---------------------------------------------------------------------
// Email and password sign-in
// ---------------------------------------------------------------------

const RATE_LIMIT_CODES = new Set(['over_request_rate_limit', 'over_email_send_rate_limit']);

// Every one of these gets the same message, so the form does not reveal
// whether the email has an account, a password, or a confirmed address.
const WRONG_CREDENTIALS_CODES = new Set([
  'invalid_credentials',
  'email_not_confirmed',
  'user_not_found',
  'user_banned',
  'validation_failed',
]);

export const WRONG_CREDENTIALS = 'That email and password did not work. Check them and try again.';

export function describePasswordSignInError(code: string | undefined): Described {
  if (code !== undefined && RATE_LIMIT_CODES.has(code)) {
    return { message: 'Too many attempts. Wait a minute, then try again.', expected: true };
  }
  if (code !== undefined && WRONG_CREDENTIALS_CODES.has(code)) {
    return { message: WRONG_CREDENTIALS, expected: true };
  }
  return { message: 'Could not sign in. Try again.', expected: false };
}

// ---------------------------------------------------------------------
// Changing a password
// ---------------------------------------------------------------------

const CHANGE_PASSWORD_MESSAGES: Readonly<Record<string, string>> = {
  same_password: 'That is your current password. Choose a new one.',
  weak_password: 'Choose a stronger password. Make it longer, or mix letters, digits, and symbols.',
  // Supabase's "secure password change" setting asks for a recent sign-in.
  reauthentication_needed: 'For safety, sign out and sign in again, then change your password.',
  reauth_nonce_missing: 'For safety, sign out and sign in again, then change your password.',
  session_not_found: 'Your session has ended. Sign in again, then change your password.',
  over_request_rate_limit: 'Too many attempts. Wait a minute, then try again.',
};

export function describeChangePasswordError(code: string | undefined): Described {
  const message = code === undefined ? undefined : CHANGE_PASSWORD_MESSAGES[code];
  return message === undefined
    ? { message: 'Could not change your password. Try again.', expected: false }
    : { message, expected: true };
}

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
