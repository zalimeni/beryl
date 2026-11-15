import { z } from 'zod';
import { clientEnvSchema } from './client';
import { EnvError, parseEnv, type EnvSource } from './parse';

/** Server-only variables, plus everything the client also needs. */
export const serverEnvSchema = clientEnvSchema.extend({
  // Optional at startup so the app runs without it. Code that needs it
  // calls requireSecretKey(), which throws a clear error when it is unset.
  SUPABASE_SECRET_KEY: z.string().min(1).optional(),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

/** Validate a source. */
export function parseServerEnv(source: EnvSource): ServerEnv {
  return parseEnv(serverEnvSchema, source, 'server');
}

let cached: ServerEnv | undefined;

/**
 * Read all variables. Server code only. It throws if called in the browser.
 * Validation is lazy: it runs on the first call, not at import time.
 */
export function getServerEnv(): ServerEnv {
  if (typeof window !== 'undefined') {
    throw new Error('getServerEnv must not be called in the browser');
  }
  cached ??= parseServerEnv(process.env);
  return cached;
}

/**
 * Return the secret key, or throw an EnvError that names it. Call this only
 * where the key is used, so the rest of the app works without it.
 */
export function requireSecretKey(env: ServerEnv): string {
  if (env.SUPABASE_SECRET_KEY === undefined) {
    throw new EnvError(
      [
        'SUPABASE_SECRET_KEY is missing. Inviting members needs it.',
        'Set it as a server-only variable in .env.local or in the Vercel project settings.',
        'See docs/configuration.md.',
      ].join('\n'),
      ['SUPABASE_SECRET_KEY'],
    );
  }
  return env.SUPABASE_SECRET_KEY;
}
