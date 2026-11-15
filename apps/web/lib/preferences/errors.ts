// Turn a database error into a message for the person. Pure, so it is tested.
// Row-level security is the real access check: a refused request lands here.

const INSUFFICIENT_PRIVILEGE = '42501';
const CHECK_VIOLATION = '23514';
/** The database raises this when a household time zone name is not a known zone. */
const INVALID_PARAMETER_VALUE = '22023';

export interface DbErrorLike {
  readonly code?: string;
  readonly message: string;
}

/** True when the database refused a time zone name. The form can then blame that field. */
export function isUnknownTimeZoneError(error: DbErrorLike): boolean {
  return error.code === INVALID_PARAMETER_VALUE;
}

export function describeDbError(error: DbErrorLike): string {
  if (error.code === INSUFFICIENT_PRIVILEGE) {
    return 'You do not have permission to do that.';
  }
  if (error.code === CHECK_VIOLATION) {
    return 'The database rejected one of the values. Check the form and try again.';
  }
  return 'Something went wrong. Try again.';
}
