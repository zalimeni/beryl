import { beforeAll, describe, expect, it } from 'vitest';
import type { Db } from './db';
import { DbError } from './db';
import {
  challenge,
  createConnectorHandler,
  MAX_BODY_BYTES,
  SUPPORTED_PROTOCOL_VERSIONS,
  type ConnectorConfig,
} from './handler';
import { verifyAccessToken } from './jwt';
import { KeySourceError } from './keys';
import { ISSUER, makeKey, NOW, signToken, validClaims, type TestKey } from './test-tokens';
import { CONNECTOR_INSTRUCTIONS } from './untrusted';

const MCP_URL = 'https://project.example.test/functions/v1/mcp';
const config: ConnectorConfig = {
  resourceUrl: MCP_URL,
  issuer: ISSUER,
  allowedOrigins: ['https://claude.ai'],
};

let key: TestKey;
let token: string;
beforeAll(async () => {
  key = await makeKey('ES256');
  token = await signToken(key);
});

function setup(options: { db?: Db; keysDown?: boolean } = {}) {
  const logs: { event: string; fields: Record<string, unknown> }[] = [];
  const tokensSeen: string[] = [];
  const db: Db = options.db ?? { select: async () => [], rpc: async () => '2026-11-18' };
  const handler = createConnectorHandler({
    config,
    verify: (t) => {
      if (options.keysDown) throw new KeySourceError('down');
      return verifyAccessToken(t, {
        issuer: ISSUER,
        audience: 'authenticated',
        nowSeconds: NOW,
        getKey: async (kid) => (kid === key.kid ? key.publicJwk : null),
      });
    },
    dbFor: (t) => {
      tokensSeen.push(t);
      return db;
    },
    logError: (event, fields) => logs.push({ event, fields }),
  });
  return { handler, logs, tokensSeen };
}

function post(body: unknown, headers: Record<string, string> = {}, auth: string | null = token) {
  return new Request(MCP_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(auth === null ? {} : { authorization: `Bearer ${auth}` }),
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const rpc = (method: string, params?: unknown, id: number | string = 1) => ({
  jsonrpc: '2.0',
  id,
  method,
  ...(params === undefined ? {} : { params }),
});

describe('protected resource metadata', () => {
  it.each([`${MCP_URL}/oauth-protected-resource`, 'http://internal/mcp/oauth-protected-resource'])(
    'is public at %s',
    async (url) => {
      const response = await setup().handler(new Request(url));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        resource: MCP_URL,
        authorization_servers: [ISSUER],
        bearer_methods_supported: ['header'],
        resource_name: 'Beryl',
      });
    },
  );
});

describe('authentication', () => {
  it.each([
    ['no token', null, challenge(config)],
    ['a garbage token', 'not-a-jwt', challenge(config, 'invalid_token')],
  ])('answers %s with 401 and the metadata pointer', async (_name, auth, header) => {
    const response = await setup().handler(post(rpc('initialize'), {}, auth));
    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toBe(header);
    expect(header).toContain(`resource_metadata="${MCP_URL}/oauth-protected-resource"`);
  });

  it.each([
    ['an expired token', { exp: NOW - 600 }],
    ['a web session token without client_id', { client_id: undefined }],
    ['a token from another issuer', { iss: 'https://other.example.test/auth/v1' }],
  ])('refuses %s with 401', async (_name, overrides) => {
    const bad = await signToken(key, validClaims(overrides));
    const response = await setup().handler(post(rpc('tools/list'), {}, bad));
    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toContain('error="invalid_token"');
  });

  it('refuses a tools/call without a token before touching the database', async () => {
    const s = setup();
    const response = await s.handler(post(rpc('tools/call', { name: 'search_recipes' }), {}, null));
    expect(response.status).toBe(401);
    expect(s.tokensSeen).toEqual([]);
  });

  it('answers 503 when the signing keys cannot be fetched', async () => {
    const s = setup({ keysDown: true });
    const response = await s.handler(post(rpc('tools/list')));
    expect(response.status).toBe(503);
    expect(s.logs).toEqual([{ event: 'verify_failed', fields: { kind: 'keys' } }]);
  });

  it('passes the caller token, and only it, to the database', async () => {
    const s = setup();
    await s.handler(post(rpc('tools/call', { name: 'search_recipes', arguments: {} })));
    expect(s.tokensSeen).toEqual([token]);
  });
});

describe('transport', () => {
  it.each([
    ['GET', 405],
    ['DELETE', 405],
    ['PUT', 405],
  ])('answers %s on the MCP URL with %i', async (method, status) => {
    const response = await setup().handler(new Request(MCP_URL, { method }));
    expect(response.status).toBe(status);
    expect(response.headers.get('allow')).toBe('POST');
  });

  it.each([
    ['https://evil.example', 403],
    ['https://claude.ai', 200],
  ])('answers Origin %s with %i', async (origin, status) => {
    const response = await setup().handler(post(rpc('ping'), { origin }));
    expect(response.status).toBe(status);
  });

  it.each([
    ['text/plain', 415],
    ['application/json; charset=utf-8', 200],
  ])('answers Content-Type %s with %i', async (type, status) => {
    const response = await setup().handler(post(rpc('ping'), { 'content-type': type }));
    expect(response.status).toBe(status);
  });

  it.each([
    ['not JSON', '{', 400, -32700],
    ['a batch', JSON.stringify([rpc('ping')]), 400, -32600],
    ['no jsonrpc field', JSON.stringify({ id: 1, method: 'ping' }), 400, -32600],
  ])('refuses %s', async (_name, body, status, code) => {
    const response = await setup().handler(post(body));
    expect(response.status).toBe(status);
    expect(((await response.json()) as { error: { code: number } }).error.code).toBe(code);
  });

  it('refuses a body over the size limit', async () => {
    const response = await setup().handler(post('x'.repeat(MAX_BODY_BYTES + 1)));
    expect(response.status).toBe(413);
  });

  it.each([
    ['a notification', { jsonrpc: '2.0', method: 'notifications/initialized' }],
    ['a response', { jsonrpc: '2.0', id: 1, result: {} }],
  ])('accepts %s with 202 and no body', async (_name, body) => {
    const response = await setup().handler(post(body));
    expect(response.status).toBe(202);
    expect(await response.text()).toBe('');
  });

  it('refuses an unsupported protocol version header after initialize', async () => {
    const response = await setup().handler(
      post(rpc('tools/list'), { 'mcp-protocol-version': '2026-07-28' }),
    );
    expect(response.status).toBe(400);
  });
});

describe('methods', () => {
  it.each([
    ['2025-06-18', '2025-06-18'],
    ['2025-11-25', '2025-11-25'],
    ['2026-07-28', SUPPORTED_PROTOCOL_VERSIONS[0]],
    [undefined, SUPPORTED_PROTOCOL_VERSIONS[0]],
  ])('initialize with %j answers %s', async (requested, version) => {
    const response = await setup().handler(post(rpc('initialize', { protocolVersion: requested })));
    const body = (await response.json()) as { result: Record<string, unknown> };
    expect(body.result).toMatchObject({
      protocolVersion: version,
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'beryl' },
      instructions: CONNECTOR_INSTRUCTIONS,
    });
  });

  it('lists the tools', async () => {
    const response = await setup().handler(post(rpc('tools/list', undefined, 'a')));
    const body = (await response.json()) as { id: string; result: { tools: { name: string }[] } };
    expect(body.id).toBe('a');
    expect(body.result.tools.map((tool) => tool.name)).toEqual([
      'search_recipes',
      'get_recipe',
      'get_week_plan',
      'get_fix_queue',
      'fix_lines',
      'mark_not_ingredient',
      'split_lines',
      'create_ingredients',
      'create_recipe',
      'update_recipe',
      'retitle_recipes',
    ]);
  });

  it.each([
    ['an unknown method', rpc('resources/list'), -32601],
    ['an unknown tool', rpc('tools/call', { name: 'delete_recipe' }), -32602],
  ])('answers %s with a JSON-RPC error', async (_name, message, code) => {
    const body = (await (await setup().handler(post(message))).json()) as {
      error: { code: number };
    };
    expect(body.error.code).toBe(code);
  });

  it('returns a tool result as JSON text', async () => {
    const body = (await (
      await setup().handler(post(rpc('tools/call', { name: 'search_recipes', arguments: {} })))
    ).json()) as {
      result: { content: { type: string; text: string }[]; isError?: boolean };
    };
    expect(body.result.isError).toBeUndefined();
    expect(JSON.parse(body.result.content[0]?.text ?? '')).toMatchObject({
      recipes: [],
      next_cursor: null,
    });
  });

  it('returns a bad argument as a tool error', async () => {
    const body = (await (
      await setup().handler(post(rpc('tools/call', { name: 'get_recipe', arguments: { id: 'x' } })))
    ).json()) as {
      result: { isError: boolean; content: { text: string }[] };
    };
    expect(body.result.isError).toBe(true);
    expect(body.result.content[0]?.text).toMatch(/id must be/);
  });

  it('hides database errors from the assistant and logs only status and code', async () => {
    const db: Db = {
      select: async () => {
        throw new DbError(500, 'XX000');
      },
      rpc: async () => null,
    };
    const s = setup({ db });
    const body = (await (
      await s.handler(
        post(rpc('tools/call', { name: 'search_recipes', arguments: { query: 'secret words' } })),
      )
    ).json()) as {
      result: { isError: boolean; content: { text: string }[] };
    };
    expect(body.result.isError).toBe(true);
    expect(body.result.content[0]?.text).not.toMatch(/XX000|secret/);
    expect(s.logs).toEqual([
      { event: 'tool_failed', fields: { tool: 'search_recipes', status: 500, code: 'XX000' } },
    ]);
  });
});
