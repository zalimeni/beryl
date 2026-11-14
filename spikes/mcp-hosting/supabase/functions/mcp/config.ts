// Runtime-neutral configuration for the MCP Edge Function.
//
// Values come from environment variables only. Names must not start with
// SUPABASE_ because Supabase reserves that prefix for its own secrets.

export interface McpConfig {
  /** Public MCP endpoint URL, exactly as entered in Claude's connector dialog. */
  resourceUrl: URL;
  /** URL of the protected resource metadata document (RFC 9728). */
  resourceMetadataUrl: URL;
  /** Supabase Auth issuer, for example https://<project-ref>.supabase.co/auth/v1 */
  issuer: string;
  /** JWKS endpoint that publishes the Auth signing keys. */
  jwksUrl: URL;
  /** Expected `aud` claim. Supabase user access tokens use "authenticated". */
  audience: string;
  /** Accept only tokens issued to an OAuth client (they carry `client_id`). */
  requireClientId: boolean;
}

export type EnvReader = (name: string) => string | undefined;

export class ConfigError extends Error {}

const METADATA_SUFFIX = "/oauth-protected-resource";

export function loadConfig(env: EnvReader): McpConfig {
  const resourceUrl = parseUrl("MCP_RESOURCE_URL", required(env, "MCP_RESOURCE_URL"));
  const issuer = trimSlash(required(env, "MCP_AUTH_ISSUER"));
  parseUrl("MCP_AUTH_ISSUER", issuer);

  const jwksRaw = env("MCP_JWKS_URL");
  const jwksUrl = parseUrl("MCP_JWKS_URL", jwksRaw ?? `${issuer}/.well-known/jwks.json`);

  const resource = trimSlash(resourceUrl.href);
  return {
    resourceUrl: new URL(resource),
    resourceMetadataUrl: new URL(resource + METADATA_SUFFIX),
    issuer,
    jwksUrl,
    audience: env("MCP_TOKEN_AUDIENCE") ?? "authenticated",
    requireClientId: (env("MCP_REQUIRE_CLIENT_ID") ?? "true") !== "false",
  };
}

/** True when the request path is the protected resource metadata document. */
export function isMetadataPath(pathname: string): boolean {
  return trimSlash(pathname).endsWith(METADATA_SUFFIX);
}

function required(env: EnvReader, name: string): string {
  const value = env(name);
  if (!value) throw new ConfigError(`missing environment variable ${name}`);
  return value;
}

function parseUrl(name: string, value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ConfigError(`${name} is not a valid URL`);
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
    throw new ConfigError(`${name} must use https outside localhost`);
  }
  return url;
}

function trimSlash(value: string): string {
  return value.replace(/\/+$/, "");
}
