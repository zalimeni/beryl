// Input validation for sign-in and member management forms. Pure, so it is
// unit tested. Server actions are public endpoints: always parse their input
// here before use, even when the form in the page looks safe.

import { z } from 'zod';
import { MEMBER_ROLES } from './access';

const email = z.string().trim().toLowerCase().max(254).pipe(z.email());

// Supabase sends 6 digits by default; the project setting allows 6 to 10.
const otpCode = z
  .string()
  .transform((value) => value.replace(/\s+/g, ''))
  .pipe(z.string().regex(/^\d{6,10}$/));

const displayName = z.string().trim().min(1).max(80);

const userId = z.uuid();

const role = z.enum(MEMBER_ROLES);

// Token hash from a Supabase email link. Only the types this app sends.
const confirmType = z.enum(['email', 'magiclink', 'invite']);
const tokenHash = z.string().min(1).max(1024);

export const schemas = {
  sendCode: z.object({ email }),
  verifyCode: z.object({ email, code: otpCode }),
  confirm: z.object({ tokenHash, type: confirmType }),
  invite: z.object({ email, displayName, role }),
  changeRole: z.object({ userId, role }),
  removeMember: z.object({ userId }),
} as const;

export type FormSchemaName = keyof typeof schemas;

export type ParseResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly fields: readonly string[] };

/**
 * Parse form input. On failure, return the names of the bad fields, never
 * the values, so callers can show a message without echoing input.
 */
export function parseForm<K extends FormSchemaName>(
  name: K,
  input: FormData | Readonly<Record<string, unknown>>,
): ParseResult<z.infer<(typeof schemas)[K]>> {
  const source = input instanceof FormData ? Object.fromEntries(input) : input;
  const result = schemas[name].safeParse(source);
  if (result.success) {
    return { ok: true, data: result.data as z.infer<(typeof schemas)[K]> };
  }
  const fields = [...new Set(result.error.issues.map((issue) => String(issue.path[0] ?? '')))];
  return { ok: false, fields };
}
