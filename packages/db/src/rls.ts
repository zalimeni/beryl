import { randomUUID } from 'node:crypto';
import type { PGlite, Results, Transaction } from '@electric-sql/pglite';

/** Who runs a statement: a signed-out request or a signed-in user. */
export type Actor =
  | { readonly kind: 'anon' }
  | { readonly kind: 'service' }
  | { readonly kind: 'user'; readonly id: string; readonly isAnonymous?: boolean };

/** A signed-out request, as made with only the publishable key. */
export const anon: Actor = { kind: 'anon' };

/** A server request made with the secret key. It maps to `service_role`. */
export const service: Actor = { kind: 'service' };

/** A signed-in user with the given auth user id. */
export function user(id: string, options: { isAnonymous?: boolean } = {}): Actor {
  return { kind: 'user', id, isAnonymous: options.isAnonymous ?? false };
}

function roleAndClaims(actor: Actor): { role: string; claims: string } {
  if (actor.kind === 'anon') {
    return { role: 'anon', claims: JSON.stringify({ role: 'anon' }) };
  }
  if (actor.kind === 'service') {
    return { role: 'service_role', claims: JSON.stringify({ role: 'service_role' }) };
  }
  return {
    role: 'authenticated',
    claims: JSON.stringify({
      sub: actor.id,
      role: 'authenticated',
      aud: 'authenticated',
      is_anonymous: actor.isAnonymous ?? false,
    }),
  };
}

/**
 * Run `fn` in a transaction as the actor, the way Supabase runs an API
 * request: switch to the `anon`, `authenticated`, or `service_role` role and set
 * `request.jwt.claims`. Both settings are local to the transaction. If
 * `fn` throws, the transaction rolls back and the error propagates.
 */
export async function asActor<T>(
  db: PGlite,
  actor: Actor,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  const { role, claims } = roleAndClaims(actor);
  return db.transaction(async (tx) => {
    await tx.query(
      `select set_config('role', $1, true), set_config('request.jwt.claims', $2, true)`,
      [role, claims],
    );
    return fn(tx);
  });
}

/** Run one statement as the actor. */
export async function queryAs<T = Record<string, unknown>>(
  db: PGlite,
  actor: Actor,
  sql: string,
  params: unknown[] = [],
): Promise<Results<T>> {
  return asActor(db, actor, (tx) => tx.query<T>(sql, params));
}

/** Optional columns for a test user in the shim's auth.users. */
export interface AuthUserOptions {
  /** Stored as given. Supabase stores emails in lower case. */
  readonly email?: string;
  /** Whether the email is confirmed. Defaults to true when an email is set. */
  readonly confirmed?: boolean;
  readonly isAnonymous?: boolean;
  readonly deleted?: boolean;
}

/** Insert a row into the shim's auth.users and return its id. */
export async function createAuthUser(
  db: PGlite,
  id: string = randomUUID(),
  options: AuthUserOptions = {},
): Promise<string> {
  const email = options.email ?? null;
  const confirmed = email !== null && (options.confirmed ?? true);
  await db.query(
    `insert into auth.users (id, email, email_confirmed_at, is_anonymous, deleted_at)
     values ($1, $2, case when $3 then now() end, $4, case when $5 then now() end)`,
    [id, email, confirmed, options.isAnonymous ?? false, options.deleted ?? false],
  );
  return id;
}
