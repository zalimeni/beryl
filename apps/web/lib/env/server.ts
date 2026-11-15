import { clientEnvSchema } from './client';
import { parseEnv, type EnvSource } from './parse';

/**
 * Server-only variables, plus everything the client also needs. Today the
 * server needs nothing extra: the app uses only the publishable key, and
 * row-level security protects data. Add server-only variables here.
 */
export const serverEnvSchema = clientEnvSchema;

export type ServerEnv = ReturnType<typeof serverEnvSchema.parse>;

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
