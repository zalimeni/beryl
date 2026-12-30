// GENERATED from packages/core/src/connector/handler.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// The HTTP side of the `mcp` Edge Function, as a plain `Request -> Response`
// function. Web-standard APIs only, so it runs the same in Deno (the Edge
// Function) and Node (the tests). Token checks and database access are
// passed in, so this file does no I/O of its own.
//
// Transport: MCP Streamable HTTP, stateless, JSON responses only, in the
// shape of protocol versions 2025-03-26 to 2025-11-25 (`initialize`, then
// one POST per message). No sessions, no SSE stream, no GET stream.
//
//   GET  <mcp url>/oauth-protected-resource   RFC 9728 metadata, public
//   POST <mcp url>                            JSON-RPC, needs a bearer token
//
// A POST without a valid token gets 401 and a `WWW-Authenticate` header
// that points to the metadata, which names Supabase Auth as the
// authorization server. See docs/connector.md.

import type { Db } from './db.ts';
import { DbError } from './db.ts';
import { TokenError, type AccessClaims } from './jwt.ts';
import { KeySourceError } from './keys.ts';
import { isToolName, runTool, TOOL_DEFINITIONS } from './tools.ts';
import { SaveUnknownError, ToolInputError } from './tools.ts';
import { CONNECTOR_INSTRUCTIONS } from './untrusted.ts';

/** Protocol versions this server speaks, newest first. */
export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'] as const;

export const SERVER_INFO = { name: 'beryl', title: 'Beryl', version: '1.0.0' } as const;

/** Largest request body, in bytes. */
export const MAX_BODY_BYTES = 64 * 1024;

export const METADATA_SUFFIX = '/oauth-protected-resource';

export interface ConnectorConfig {
  /** The MCP URL exactly as entered in Claude, such as `https://<ref>.supabase.co/functions/v1/mcp`. */
  readonly resourceUrl: string;
  /** The Supabase Auth URL, such as `https://<ref>.supabase.co/auth/v1`. */
  readonly issuer: string;
  /** Browser origins allowed to call. A request with any other `Origin` gets 403. */
  readonly allowedOrigins: readonly string[];
  /** The web app's base address, with no trailing slash, for links. Null or absent when not set. */
  readonly appUrl?: string | null;
}

export interface ConnectorDeps {
  readonly config: ConnectorConfig;
  /** Verify a bearer token. Throws TokenError for a bad token, KeySourceError when keys are unavailable. */
  readonly verify: (token: string) => Promise<AccessClaims>;
  /** A Db that runs as the holder of this verified token. */
  readonly dbFor: (token: string) => Db;
  /** Log a server-side fault. Gets only an event name and safe fields: never a token or stored text. */
  readonly logError: (event: string, fields: Record<string, unknown>) => void;
}

type JsonRpcId = string | number;

const JSON_HEADERS = { 'content-type': 'application/json', 'cache-control': 'no-store' };

function json(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...extra } });
}

function rpcError(id: JsonRpcId | null, code: number, message: string): object {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

function rpcResult(id: JsonRpcId, result: object): object {
  return { jsonrpc: '2.0', id, result };
}

/** RFC 9728 protected resource metadata. */
export function protectedResourceMetadata(config: ConnectorConfig): object {
  return {
    resource: config.resourceUrl,
    authorization_servers: [config.issuer],
    bearer_methods_supported: ['header'],
    resource_name: 'Beryl',
  };
}

/** The `WWW-Authenticate` value for a 401. */
export function challenge(config: ConnectorConfig, error?: 'invalid_token'): string {
  const metadata = `${config.resourceUrl}${METADATA_SUFFIX}`;
  const parts = [`resource_metadata="${metadata}"`];
  if (error !== undefined) parts.unshift(`error="${error}"`);
  return `Bearer ${parts.join(', ')}`;
}

/** The token from `Authorization: Bearer <token>`, or null. */
export function bearerToken(header: string | null): string | null {
  const match = header === null ? null : /^Bearer ([A-Za-z0-9._~+/-]+=*)$/i.exec(header.trim());
  return match?.[1] ?? null;
}

export function createConnectorHandler(
  deps: ConnectorDeps,
): (request: Request) => Promise<Response> {
  const { config } = deps;

  async function authenticate(request: Request): Promise<{ token: string } | Response> {
    const token = bearerToken(request.headers.get('authorization'));
    if (token === null) {
      return json(401, rpcError(null, -32001, 'Sign-in required'), {
        'www-authenticate': challenge(config),
      });
    }
    try {
      await deps.verify(token);
      return { token };
    } catch (error) {
      if (error instanceof TokenError) {
        return json(401, rpcError(null, -32001, 'Invalid or expired token'), {
          'www-authenticate': challenge(config, 'invalid_token'),
        });
      }
      deps.logError('verify_failed', { kind: error instanceof KeySourceError ? 'keys' : 'other' });
      return json(503, rpcError(null, -32603, 'Sign-in check unavailable, try again'), {
        'retry-after': '5',
      });
    }
  }

  return async (request) => {
    const url = new URL(request.url);
    if (url.pathname.endsWith(METADATA_SUFFIX)) {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
      }
      return json(200, protectedResourceMetadata(config), {
        'cache-control': 'public, max-age=300',
        'access-control-allow-origin': '*',
      });
    }
    if (request.method !== 'POST') {
      return new Response(null, { status: 405, headers: { allow: 'POST' } });
    }

    const origin = request.headers.get('origin');
    if (origin !== null && !config.allowedOrigins.includes(origin)) {
      return json(403, rpcError(null, -32600, 'Origin not allowed'));
    }

    const auth = await authenticate(request);
    if (auth instanceof Response) return auth;

    const contentType = request.headers.get('content-type') ?? '';
    if (!/^application\/json\s*(;|$)/i.test(contentType)) {
      return json(415, rpcError(null, -32700, 'Content-Type must be application/json'));
    }
    const body = await readBody(request);
    if (body === null) return json(413, rpcError(null, -32600, 'Request too large'));

    let message: unknown;
    try {
      message = JSON.parse(body);
    } catch {
      return json(400, rpcError(null, -32700, 'Parse error'));
    }
    return handleMessage(message, request.headers.get('mcp-protocol-version'), auth.token);
  };

  async function handleMessage(
    message: unknown,
    versionHeader: string | null,
    token: string,
  ): Promise<Response> {
    if (typeof message !== 'object' || message === null || Array.isArray(message)) {
      return json(400, rpcError(null, -32600, 'Expected one JSON-RPC message'));
    }
    const msg = message as Record<string, unknown>;
    if (msg['jsonrpc'] !== '2.0') return json(400, rpcError(null, -32600, 'Invalid Request'));
    const method = msg['method'];
    const id = msg['id'];
    // A notification or a response needs no answer.
    if (typeof method !== 'string' || id === undefined) return new Response(null, { status: 202 });
    if (typeof id !== 'string' && typeof id !== 'number') {
      return json(400, rpcError(null, -32600, 'Invalid id'));
    }
    if (
      method !== 'initialize' &&
      versionHeader !== null &&
      !(SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(versionHeader)
    ) {
      return json(400, rpcError(id, -32600, 'Unsupported MCP-Protocol-Version; send initialize'));
    }
    const params = msg['params'];
    const paramsRecord =
      typeof params === 'object' && params !== null && !Array.isArray(params)
        ? (params as Record<string, unknown>)
        : {};

    switch (method) {
      case 'initialize':
        return json(200, rpcResult(id, initializeResult(paramsRecord['protocolVersion'])));
      case 'ping':
        return json(200, rpcResult(id, {}));
      case 'tools/list':
        return json(200, rpcResult(id, { tools: TOOL_DEFINITIONS }));
      case 'tools/call':
        return json(200, await callTool(id, paramsRecord, token));
      default:
        return json(200, rpcError(id, -32601, 'Method not found'));
    }
  }

  async function callTool(
    id: JsonRpcId,
    params: Record<string, unknown>,
    token: string,
  ): Promise<object> {
    const name = params['name'];
    if (!isToolName(name)) return rpcError(id, -32602, 'Unknown tool');
    try {
      const result = await runTool(deps.dbFor(token), name, params['arguments'], {
        appUrl: config.appUrl ?? null,
      });
      return rpcResult(id, { content: [{ type: 'text', text: JSON.stringify(result) }] });
    } catch (error) {
      if (error instanceof ToolInputError) return rpcResult(id, toolError(error.message));
      const cause = error instanceof SaveUnknownError ? error.cause : error;
      deps.logError('tool_failed', {
        tool: name,
        status: cause instanceof DbError ? cause.status : null,
        code: cause instanceof DbError ? cause.code : null,
      });
      if (error instanceof SaveUnknownError) return rpcResult(id, toolError(error.message));
      return rpcResult(id, toolError('Beryl could not load that just now. Try again.'));
    }
  }
}

function toolError(message: string): object {
  return { isError: true, content: [{ type: 'text', text: message }] };
}

/** Echo a supported version; otherwise offer the newest this server speaks. */
export function initializeResult(requested: unknown): object {
  const protocolVersion = (SUPPORTED_PROTOCOL_VERSIONS as readonly unknown[]).includes(requested)
    ? (requested as string)
    : SUPPORTED_PROTOCOL_VERSIONS[0];
  return {
    protocolVersion,
    capabilities: { tools: { listChanged: false } },
    serverInfo: SERVER_INFO,
    instructions: CONNECTOR_INSTRUCTIONS,
  };
}

/** The body as text, or null when it is larger than MAX_BODY_BYTES. */
async function readBody(request: Request): Promise<string | null> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > MAX_BODY_BYTES) return null;
  if (request.body === null) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}
