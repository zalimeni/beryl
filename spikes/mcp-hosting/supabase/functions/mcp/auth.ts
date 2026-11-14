// Resource-server side of OAuth for the MCP endpoint.
//
// Supabase Auth (OAuth 2.1 server) is the authorization server. It handles
// client registration, sign-in, consent, tokens and refresh. This file only
// has to (1) publish protected resource metadata so Claude can find Supabase
// Auth, and (2) verify the bearer token on every MCP request.

import { type AuthInfo, OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import { errors as joseErrors, type JWTPayload, jwtVerify, type JWTVerifyGetKey } from "jose";
import type { McpConfig } from "./config.ts";

/** Caller identity handed to tools through `AuthInfo.extra`. */
export interface Caller {
  userId: string;
  clientId: string;
  /** Postgres role from the token, normally "authenticated". Not the app role. */
  dbRole: string;
}

/** Supabase access-token claims this server reads. */
interface SupabaseClaims extends JWTPayload {
  role?: string;
  client_id?: string;
  scope?: string;
}

/** RFC 9728 protected resource metadata for this MCP server. */
export function protectedResourceMetadata(config: McpConfig) {
  return {
    resource: config.resourceUrl.href,
    authorization_servers: [config.issuer],
    bearer_methods_supported: ["header"],
    resource_name: "Beryl MCP (spike)",
  };
}

/**
 * The single token-verification step. Everything the server trusts about the
 * caller comes from here.
 *
 * It checks the signature against the Supabase Auth JWKS (asymmetric keys
 * only), the issuer, the audience, the expiry, and that the token was issued
 * to an OAuth client. It returns the AuthInfo shape the MCP SDK expects.
 *
 * TODO(live project): confirm against a real Supabase OAuth token that
 * `client_id` and `scope` claims appear as documented, and that `iss`
 * equals MCP_AUTH_ISSUER exactly. Then add the app-role lookup (admin,
 * editor, groceries) here or in the tools via an RLS-scoped client.
 */
export async function verifyAccessToken(
  token: string,
  config: McpConfig,
  keys: JWTVerifyGetKey,
): Promise<AuthInfo> {
  const claims = await verifyJwt(token, config, keys);

  if (!claims.sub) throw invalidToken("token has no subject");
  if (typeof claims.exp !== "number") throw invalidToken("token has no expiry");
  if (config.requireClientId && !claims.client_id) {
    throw invalidToken("token was not issued to an oauth client");
  }

  const caller: Caller = {
    userId: claims.sub,
    clientId: claims.client_id ?? "",
    dbRole: claims.role ?? "",
  };
  return {
    token,
    clientId: caller.clientId,
    scopes: claims.scope ? claims.scope.split(" ").filter(Boolean) : [],
    expiresAt: claims.exp,
    extra: { caller },
  };
}

async function verifyJwt(
  token: string,
  config: McpConfig,
  keys: JWTVerifyGetKey,
): Promise<SupabaseClaims> {
  try {
    const { payload } = await jwtVerify<SupabaseClaims>(token, keys, {
      issuer: config.issuer,
      audience: config.audience,
      algorithms: ["ES256", "RS256"],
    });
    return payload;
  } catch (error) {
    if (error instanceof joseErrors.JWKSTimeout || error instanceof joseErrors.JWKSInvalid) {
      // Key source is down or broken: a server problem, not a bad token.
      throw new OAuthError(OAuthErrorCode.ServerError, "signing keys unavailable");
    }
    throw invalidToken("token verification failed");
  }
}

function invalidToken(message: string): OAuthError {
  return new OAuthError(OAuthErrorCode.InvalidToken, message);
}

/** Reads the verified caller back out of AuthInfo inside a tool. */
export function callerOf(authInfo: AuthInfo | undefined): Caller | undefined {
  const caller = authInfo?.extra?.caller;
  return caller && typeof caller === "object" ? (caller as Caller) : undefined;
}
