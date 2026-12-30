// GENERATED from packages/core/src/connector/config.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// Read the connector's settings from the environment. Pure: the reader is
// passed in.
//
// Supabase sets SUPABASE_URL and the publishable key in every Edge Function.
// The MCP URL and the issuer follow from SUPABASE_URL, so the function
// needs no secrets of its own. BERYL_APP_URL, the web app's address, is
// optional: with it, results link to a recipe. MCP_RESOURCE_URL overrides the MCP URL, for
// a custom domain; it must equal the URL entered in Claude exactly.
// MCP_AUTH_ISSUER overrides the issuer, should the tokens' `iss` differ. This
// file never reads a secret or service-role key.

import type { ConnectorConfig } from './handler.ts';

export type EnvReader = (name: string) => string | undefined;

/** The function's name, and so the last part of its URL. */
export const FUNCTION_NAME = 'mcp';

/** Browser origins allowed by default. Claude calls from its servers, so most calls have none. */
export const DEFAULT_ALLOWED_ORIGINS = ['https://claude.ai', 'https://claude.com'] as const;

export interface ConnectorSettings {
  readonly config: ConnectorConfig;
  readonly supabaseUrl: string;
  readonly publishableKey: string;
  readonly jwksUrl: string;
}

function httpsUrl(name: string, value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} is not a URL`);
  }
  const local =
    url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === 'kong';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new Error(`${name} must use https`);
  }
  return value.replace(/\/+$/, '');
}

/**
 * The web app's base address from BERYL_APP_URL, with no trailing slash, or
 * null. grocery-sync reads the same secret. A missing or bad value only means
 * that results give a path, so it never stops the function.
 */
function appUrl(value: string | undefined): string | null {
  try {
    const url = new URL(value?.trim() ?? '');
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return `${url.origin}${url.pathname}`.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

/** The publishable key: a new-style key if there is one, else the legacy anon key. */
export function publishableKey(env: EnvReader): string {
  const keys = env('SUPABASE_PUBLISHABLE_KEYS');
  let key: string | undefined;
  if (keys) {
    const parsed: unknown = JSON.parse(keys);
    const value =
      typeof parsed === 'object' && parsed !== null
        ? (parsed as Record<string, unknown>)['default']
        : undefined;
    if (typeof value === 'string' && value !== '') key = value;
  }
  key ??= env('SUPABASE_ANON_KEY');
  if (!key) throw new Error('no Supabase publishable key in the environment');
  // A guard against a misconfigured environment: never send a secret key.
  if (key.startsWith('sb_secret_')) throw new Error('refusing a secret key as the publishable key');
  return key;
}

export function connectorSettings(env: EnvReader): ConnectorSettings {
  const raw = env('SUPABASE_URL');
  if (!raw) throw new Error('SUPABASE_URL is not set');
  const supabaseUrl = httpsUrl('SUPABASE_URL', raw);
  const override = env('MCP_RESOURCE_URL');
  const resourceUrl = override
    ? httpsUrl('MCP_RESOURCE_URL', override)
    : `${supabaseUrl}/functions/v1/${FUNCTION_NAME}`;
  const issuerOverride = env('MCP_AUTH_ISSUER');
  const issuer = issuerOverride
    ? httpsUrl('MCP_AUTH_ISSUER', issuerOverride)
    : `${supabaseUrl}/auth/v1`;
  const extraOrigins = (env('MCP_ALLOWED_ORIGINS') ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin !== '');
  return {
    config: {
      resourceUrl,
      issuer,
      allowedOrigins: [...DEFAULT_ALLOWED_ORIGINS, ...extraOrigins],
      appUrl: appUrl(env('BERYL_APP_URL')),
    },
    supabaseUrl,
    publishableKey: publishableKey(env),
    jwksUrl: `${issuer}/.well-known/jwks.json`,
  };
}
