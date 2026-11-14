// Deno smoke test for the real Edge Function entry point (index.ts).
//
// It starts a local JWKS endpoint that stands in for Supabase Auth, then
// runs index.ts as a separate Deno process (Deno.serve on port 8000, the
// Deno default) and talks to it over HTTP.
//
// Run: deno test --allow-net --allow-env --allow-read --allow-run test/deno_smoke_test.ts

import { exportJWK, generateKeyPair, SignJWT } from "npm:jose@6.2.17";

const FUNCTION_DIR = new URL("../supabase/functions/mcp/", import.meta.url);
const PORT = 8000;
const BASE = `http://127.0.0.1:${PORT}`;
const RESOURCE = `${BASE}/mcp`;
const ACCEPT = "application/json, text/event-stream";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function waitForServer(url: string, attempts = 100): Promise<void> {
  for (let i = 0; i < attempts; i++) {
    try {
      const response = await fetch(url);
      await response.body?.cancel();
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  throw new Error(`server at ${url} did not start`);
}

async function readRpc(response: Response) {
  const text = await response.text();
  const line = text.split("\n").find((l) => l.startsWith("data: "));
  return JSON.parse(line ? line.slice(6) : text);
}

Deno.test("index.ts boots under Deno and serves MCP behind OAuth", async () => {
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "smoke", alg: "ES256", use: "sig" };
  const jwks = Deno.serve({ port: 0, onListen() {} }, () => Response.json({ keys: [jwk] }));
  const issuer = `http://127.0.0.1:${jwks.addr.port}/auth/v1`;

  const child = new Deno.Command(Deno.execPath(), {
    args: ["run", "--allow-net", "--allow-env", "--allow-read", "index.ts"],
    cwd: FUNCTION_DIR,
    env: {
      MCP_RESOURCE_URL: RESOURCE,
      MCP_AUTH_ISSUER: issuer,
      MCP_JWKS_URL: `${issuer}/.well-known/jwks.json`,
    },
    stdout: "null",
    stderr: "inherit",
  }).spawn();

  try {
    await waitForServer(`${RESOURCE}/oauth-protected-resource`);

    const meta = await (await fetch(`${RESOURCE}/oauth-protected-resource`)).json();
    assert(meta.resource === RESOURCE, "metadata resource mismatch");
    assert(meta.authorization_servers[0] === issuer, "metadata issuer mismatch");

    const init = {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "smoke", version: "0" } },
    };
    const post = (body: unknown, token?: string) =>
      fetch(RESOURCE, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: ACCEPT,
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
      });

    const anonymous = await post(init);
    await anonymous.body?.cancel();
    assert(anonymous.status === 401, `expected 401, got ${anonymous.status}`);
    assert(
      anonymous.headers.get("www-authenticate")?.includes("resource_metadata="),
      "missing resource_metadata pointer",
    );

    const now = Math.floor(Date.now() / 1000);
    const token = await new SignJWT({
      iss: issuer,
      aud: "authenticated",
      sub: "00000000-0000-4000-8000-000000000001",
      role: "authenticated",
      client_id: "00000000-0000-4000-8000-0000000000c1",
      iat: now,
      exp: now + 600,
    }).setProtectedHeader({ alg: "ES256", kid: "smoke" }).sign(privateKey);

    const initReply = await readRpc(await post(init, token));
    assert(initReply.result?.serverInfo?.name === "beryl-mcp-spike", "initialize failed");

    const callReply = await readRpc(
      await post({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "echo_note", arguments: { note: "hello from deno" } },
      }, token),
    );
    const echoed = JSON.parse(callReply.result.content[0].text);
    assert(echoed.accepted === true && echoed.note === "hello from deno", "echo_note failed");
  } finally {
    child.kill("SIGTERM");
    await child.status;
    await jwks.shutdown();
  }
});
