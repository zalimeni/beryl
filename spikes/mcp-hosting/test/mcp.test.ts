// Drives the MCP server through the protocol, in process, under Node.
//
// The test plays the part of Supabase Auth: it makes its own ES256 key pair,
// publishes the public key as a local JWKS, and signs access tokens with
// the claims Supabase documents for OAuth tokens. Nothing here talks to a
// network or a real project.

import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { createLocalJWKSet, exportJWK, generateKeyPair, type JWTPayload, SignJWT } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { type App, createApp } from "../supabase/functions/mcp/app.ts";
import { loadConfig, type McpConfig } from "../supabase/functions/mcp/config.ts";

const RESOURCE = "http://localhost:54321/functions/v1/mcp";
const ISSUER = "http://localhost:54321/auth/v1";
const USER_ID = "00000000-0000-4000-8000-000000000001";
const CLIENT_ID = "00000000-0000-4000-8000-0000000000c1";
const KID = "test-key";

type SigningKey = CryptoKey;

let config: McpConfig;
let app: App;
let signingKey: SigningKey;
let otherKey: SigningKey;

beforeAll(async () => {
  const env: Record<string, string> = { MCP_RESOURCE_URL: RESOURCE, MCP_AUTH_ISSUER: ISSUER };
  config = loadConfig((name) => env[name]);

  const pair = await generateKeyPair("ES256");
  signingKey = pair.privateKey;
  otherKey = (await generateKeyPair("ES256")).privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: KID, alg: "ES256", use: "sig" };
  app = createApp(config, createLocalJWKSet({ keys: [jwk] }));
});

async function mintToken(overrides: JWTPayload = {}, key: SigningKey = signingKey): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const claims: JWTPayload = {
    iss: ISSUER,
    aud: "authenticated",
    sub: USER_ID,
    role: "authenticated",
    client_id: CLIENT_ID,
    scope: "email",
    iat: now,
    exp: now + 3600,
    ...overrides,
  };
  return new SignJWT(claims).setProtectedHeader({ alg: "ES256", kid: KID }).sign(key);
}

function rpc(body: unknown, token?: string): Request {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
  };
  if (token) headers.authorization = `Bearer ${token}`;
  return new Request(RESOURCE, { method: "POST", headers, body: JSON.stringify(body) });
}

const initialize = (protocolVersion: string) => ({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: { protocolVersion, capabilities: {}, clientInfo: { name: "test", version: "0" } },
});

/** Reads a JSON-RPC reply that may come back as JSON or as one SSE event. */
async function readRpc(response: Response): Promise<any> {
  const text = await response.text();
  if (response.headers.get("content-type")?.includes("text/event-stream")) {
    const data = text.split("\n").find((line) => line.startsWith("data: "));
    return JSON.parse(data!.slice("data: ".length));
  }
  return JSON.parse(text);
}

async function connectClient(token: string): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(RESOURCE), {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
    fetch: (url, init) => app.fetch(new Request(url, init)),
  });
  const client = new Client({ name: "spike-test", version: "0.0.1" });
  await client.connect(transport);
  return client;
}

function textOf(result: any): any {
  return JSON.parse(result.content[0].text);
}

describe("discovery", () => {
  it("rejects an unauthenticated initialize with 401 and a resource_metadata pointer", async () => {
    const response = await app.fetch(rpc(initialize("2025-06-18")));
    expect(response.status).toBe(401);
    const challenge = response.headers.get("www-authenticate") ?? "";
    expect(challenge).toMatch(/^Bearer /);
    expect(challenge).toContain(`resource_metadata="${RESOURCE}/oauth-protected-resource"`);
  });

  it("serves protected resource metadata without a token", async () => {
    const response = await app.fetch(new Request(`${RESOURCE}/oauth-protected-resource`));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      resource: RESOURCE,
      authorization_servers: [ISSUER],
      bearer_methods_supported: ["header"],
      resource_name: "Beryl MCP (spike)",
    });
  });
});

describe("token verification", () => {
  const now = () => Math.floor(Date.now() / 1000);
  const cases: Array<[string, () => Promise<string>]> = [
    ["expired token", () => mintToken({ iat: now() - 7200, exp: now() - 3600 })],
    ["wrong issuer", () => mintToken({ iss: "http://localhost:54321/other/v1" })],
    ["wrong audience", () => mintToken({ aud: "anon" })],
    ["no client_id (plain web session token)", () => mintToken({ client_id: undefined })],
    ["signed by another key", () => mintToken({}, otherKey)],
    ["not a JWT", async () => "not-a-jwt"],
  ];

  for (const [name, makeToken] of cases) {
    it(`rejects ${name} with 401`, async () => {
      const response = await app.fetch(rpc(initialize("2025-06-18"), await makeToken()));
      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toContain('error="invalid_token"');
    });
  }

  it("rejects an unauthenticated tools/call with 401", async () => {
    const call = {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "echo_note", arguments: { note: "hello" } },
    };
    const response = await app.fetch(rpc(call));
    expect(response.status).toBe(401);
  });
});

describe("MCP protocol with a valid token", () => {
  for (const version of ["2025-06-18", "2025-11-25"]) {
    it(`answers a raw initialize at protocol ${version}`, async () => {
      const response = await app.fetch(rpc(initialize(version), await mintToken()));
      expect(response.status).toBe(200);
      const reply = await readRpc(response);
      expect(reply.result.protocolVersion).toBe(version);
      expect(reply.result.serverInfo.name).toBe("beryl-mcp-spike");
      expect(reply.result.capabilities.tools).toBeDefined();
    });
  }

  it("initializes, lists tools, and calls both tools through the official client", async () => {
    const client = await connectClient(await mintToken());

    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(["echo_note", "ping_context"]);
    expect(tools.find((tool) => tool.name === "ping_context")?.annotations?.readOnlyHint).toBe(true);

    const ping = textOf(await client.callTool({ name: "ping_context", arguments: {} }));
    expect(ping).toMatchObject({ status: "ok", caller: { userId: USER_ID, clientId: CLIENT_ID } });

    const echo = await client.callTool({ name: "echo_note", arguments: { note: "  buy basil  " } });
    expect(echo.isError).toBeFalsy();
    expect(textOf(echo)).toEqual({ accepted: true, note: "buy basil", length: 9, userId: USER_ID });

    await client.close();
  });

  it("rejects invalid echo_note input as a tool error", async () => {
    const client = await connectClient(await mintToken());
    for (const note of ["   ", "x".repeat(281), "bad\u0007bell"]) {
      const result = await client.callTool({ name: "echo_note", arguments: { note } });
      expect(result.isError).toBe(true);
    }
    await client.close();
  });
});
