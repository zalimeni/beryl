import { z } from 'zod';
import { parseEnv, type EnvSource } from './parse';

const requiredString = z.string().min(1);

/** Variables that are safe to expose to the browser. */
export const clientEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: requiredString.pipe(z.url()),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: requiredString,
});

export type ClientEnv = z.infer<typeof clientEnvSchema>;

/** Validate a source. Only client-safe variables are kept in the result. */
export function parseClientEnv(source: EnvSource): ClientEnv {
  return parseEnv(clientEnvSchema, source, 'client');
}

let cached: ClientEnv | undefined;

/**
 * Read the client-safe variables. Validation is lazy: it runs on the first
 * call, not at import time, so `next build` works with no values set.
 *
 * Next.js inlines NEXT_PUBLIC_ variables only when they are written out in
 * full as `process.env.NAME`. Do not replace these with a loop or a spread.
 */
export function getClientEnv(): ClientEnv {
  cached ??= parseClientEnv({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  });
  return cached;
}
