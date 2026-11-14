import { z } from 'zod';
import { clientEnvSchema } from './client';
import { parseEnv, type EnvSource } from './parse';

/** Server-only variables, plus everything the client also needs. */
export const serverEnvSchema = clientEnvSchema.extend({
  // Optional for now. A later issue makes it required where it is used.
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
