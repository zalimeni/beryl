// Runtime-neutral request handler: Request in, Response out.
// It runs unchanged on Supabase Edge Functions (Deno), Node, or a Vercel
// function. The Deno entry point is index.ts.

import { createMcpHandler, requireBearerAuth } from "@modelcontextprotocol/server";
import type { JWTVerifyGetKey } from "jose";
import { protectedResourceMetadata, verifyAccessToken } from "./auth.ts";
import { isMetadataPath, type McpConfig } from "./config.ts";
import { buildServer } from "./tools.ts";

export interface App {
  fetch: (request: Request) => Promise<Response>;
}

export function createApp(config: McpConfig, keys: JWTVerifyGetKey): App {
  const mcp = createMcpHandler((ctx) => buildServer(ctx.authInfo));
  const gate = requireBearerAuth({
    verifier: { verifyAccessToken: (token) => verifyAccessToken(token, config, keys) },
    resourceMetadataUrl: config.resourceMetadataUrl.href,
  });
  const metadata = JSON.stringify(protectedResourceMetadata(config));

  return {
    async fetch(request: Request): Promise<Response> {
      // Discovery must stay public: Claude reads it before it has a token.
      if (isMetadataPath(new URL(request.url).pathname)) {
        return metadataResponse(request, metadata);
      }
      // Every MCP request needs a valid token. A 401 with a
      // WWW-Authenticate resource_metadata pointer starts Claude's sign-in.
      const auth = await gate(request);
      if (auth instanceof Response) return auth;
      return mcp.fetch(request, { authInfo: auth });
    },
  };
}

function metadataResponse(request: Request, body: string): Response {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
  }
  return new Response(request.method === "HEAD" ? null : body, {
    status: 200,
    headers: { "content-type": "application/json", "cache-control": "public, max-age=300" },
  });
}
