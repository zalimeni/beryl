import { describe, expect, it, vi } from 'vitest';
import { FETCH_LIMITS, fetchRecipePage, USER_AGENT, type FetchDeps } from './fetch-page';

const PAGE = '<html><body>hello</body></html>';
const PUBLIC_IP = '93.184.216.34';

type Reply = Response | (() => Response | Promise<Response>);

/** A fake network: replies by address, and a resolver that answers by host. */
function network(
  replies: Record<string, Reply>,
  dns: Record<string, string[]> = {},
  options: Partial<FetchDeps> = {},
) {
  const fetchMock = vi.fn(async (input: string | URL | Request, _init?: RequestInit) => {
    const url = String(input);
    const reply = replies[url];
    if (reply === undefined) throw new Error(`no reply for ${url}`);
    return typeof reply === 'function' ? reply() : reply;
  });
  const resolveMock = vi.fn(async (hostname: string) => {
    const answer = dns[hostname];
    if (answer === undefined) return [PUBLIC_IP];
    return answer;
  });
  const deps: FetchDeps = {
    fetch: fetchMock as unknown as typeof fetch,
    resolve: resolveMock,
    ...options,
  };
  return { deps, fetchMock, resolveMock };
}

const html = (body = PAGE, type = 'text/html; charset=utf-8') =>
  new Response(body, { status: 200, headers: { 'content-type': type } });
const redirect = (location: string | null, status = 302) =>
  new Response(null, { status, headers: location === null ? {} : { location } });

describe('a normal fetch', () => {
  it('returns the page text and the final address', async () => {
    const { deps } = network({ 'https://recipes.example/soup': html() });
    expect(await fetchRecipePage('https://recipes.example/soup', deps)).toEqual({
      ok: true,
      html: PAGE,
      finalUrl: 'https://recipes.example/soup',
    });
  });

  it('sends a plain request: manual redirects, no credentials, no cookies', async () => {
    const { deps, fetchMock } = network({ 'https://recipes.example/soup': html() });
    await fetchRecipePage('https://recipes.example/soup', deps);
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(init.redirect).toBe('manual');
    expect(init.credentials).toBe('omit');
    expect(init.method).toBe('GET');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    const headers = init.headers as Record<string, string>;
    expect(headers['user-agent']).toBe(USER_AGENT);
    expect(USER_AGENT).toMatch(/^BerylRecipeImport\/\d/);
    expect(Object.keys(headers).map((name) => name.toLowerCase())).not.toContain('cookie');
    expect(Object.keys(headers).map((name) => name.toLowerCase())).not.toContain('authorization');
  });

  it('accepts xhtml', async () => {
    const { deps } = network({
      'https://recipes.example/x': html(PAGE, 'application/xhtml+xml'),
    });
    expect((await fetchRecipePage('https://recipes.example/x', deps)).ok).toBe(true);
  });

  it('upgrades http to https before fetching', async () => {
    const { deps, fetchMock } = network({ 'https://recipes.example/soup': html() });
    const result = await fetchRecipePage('http://recipes.example/soup', deps);
    expect(result.ok).toBe(true);
    expect(fetchMock.mock.calls.map((call) => String(call[0]))).toEqual([
      'https://recipes.example/soup',
    ]);
  });

  it('decodes the charset the server names, and falls back to UTF-8', async () => {
    const latin1 = new Response(new Uint8Array([0x63, 0x61, 0x66, 0xe9]), {
      headers: { 'content-type': 'text/html; charset=iso-8859-1' },
    });
    const unknown = new Response('café', {
      headers: { 'content-type': 'text/html; charset=not-a-charset' },
    });
    const { deps } = network({
      'https://recipes.example/a': latin1,
      'https://recipes.example/b': unknown,
    });
    const first = await fetchRecipePage('https://recipes.example/a', deps);
    const second = await fetchRecipePage('https://recipes.example/b', deps);
    expect(first.ok && first.html).toBe('café');
    expect(second.ok && second.html).toBe('café');
  });
});

describe('address rules', () => {
  it.each([
    ['not a url', 'invalid-url'],
    ['', 'invalid-url'],
    ['ftp://recipes.example/', 'invalid-url'],
    ['https://user:pw@recipes.example/', 'invalid-url'],
    ['https://recipes.example:8443/', 'invalid-url'],
    ['http://recipes.example:8080/', 'invalid-url'],
    ['https://127.0.0.1/', 'blocked'],
    ['https://[::1]/', 'blocked'],
    ['https://169.254.169.254/latest/meta-data/', 'blocked'],
    ['https://2130706433/', 'blocked'],
    ['https://localhost/', 'blocked'],
    ['https://printer.local/', 'blocked'],
    ['https://db.internal/', 'blocked'],
    ['https://app.localhost/', 'blocked'],
  ])('refuses %j as %s without any network use', async (address, kind) => {
    const { deps, fetchMock, resolveMock } = network({});
    const result = await fetchRecipePage(address, deps);
    expect(result).toMatchObject({ ok: false, failure: { kind } });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(resolveMock).not.toHaveBeenCalled();
  });

  it('says which rule an invalid address broke', async () => {
    const { deps } = network({});
    expect(await fetchRecipePage('https://u:p@recipes.example/', deps)).toEqual({
      ok: false,
      failure: { kind: 'invalid-url', detail: 'credentials' },
    });
  });
});

describe('resolved address rules', () => {
  it.each([
    ['loopback', '127.0.0.1'],
    ['loopback range', '127.8.8.8'],
    ['private 10/8', '10.1.2.3'],
    ['private 172.16/12', '172.20.0.5'],
    ['private 192.168/16', '192.168.1.20'],
    ['link-local', '169.254.10.10'],
    ['metadata', '169.254.169.254'],
    ['carrier-grade NAT', '100.64.0.9'],
    ['multicast', '224.0.0.251'],
    ['unspecified', '0.0.0.0'],
    ['IPv6 loopback', '::1'],
    ['IPv6 unspecified', '::'],
    ['IPv6 link-local', 'fe80::1'],
    ['IPv6 unique local', 'fd12:3456::1'],
    ['IPv6 multicast', 'ff02::1'],
    ['IPv6 metadata', 'fd00:ec2::254'],
    ['IPv4-mapped loopback', '::ffff:127.0.0.1'],
    ['IPv4-mapped private', '::ffff:10.0.0.1'],
    ['IPv4-mapped metadata', '::ffff:a9fe:a9fe'],
    ['an answer that is not an address', 'not-an-ip'],
  ])('refuses a name that resolves to %s (%s)', async (_name, address) => {
    const { deps, fetchMock } = network({}, { 'sneaky.example': [address] });
    const result = await fetchRecipePage('https://sneaky.example/', deps);
    expect(result).toEqual({ ok: false, failure: { kind: 'blocked' } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses a name when any one of its addresses is blocked', async () => {
    const { deps, fetchMock } = network({}, { 'mixed.example': [PUBLIC_IP, '10.0.0.1'] });
    const result = await fetchRecipePage('https://mixed.example/', deps);
    expect(result).toEqual({ ok: false, failure: { kind: 'blocked' } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('allows a name that resolves only to public addresses', async () => {
    const { deps } = network(
      { 'https://ok.example/': html() },
      { 'ok.example': [PUBLIC_IP, '2606:4700:4700::1111'] },
    );
    expect((await fetchRecipePage('https://ok.example/', deps)).ok).toBe(true);
  });

  it('reports a name that does not resolve as unreachable', async () => {
    const { deps } = network({}, { 'nothing.example': [] });
    expect(await fetchRecipePage('https://nothing.example/', deps)).toEqual({
      ok: false,
      failure: { kind: 'unreachable' },
    });
    const failing: FetchDeps = {
      fetch: vi.fn() as unknown as typeof fetch,
      resolve: () => Promise.reject(new Error('ENOTFOUND')),
    };
    expect(await fetchRecipePage('https://nothing.example/', failing)).toEqual({
      ok: false,
      failure: { kind: 'unreachable' },
    });
  });
});

describe('redirects', () => {
  it('follows a redirect to another host', async () => {
    const { deps, resolveMock } = network({
      'https://short.example/a': redirect('https://recipes.example/soup'),
      'https://recipes.example/soup': html(),
    });
    const result = await fetchRecipePage('https://short.example/a', deps);
    expect(result).toMatchObject({ ok: true, finalUrl: 'https://recipes.example/soup' });
    expect(resolveMock.mock.calls.map((call) => call[0])).toEqual([
      'short.example',
      'recipes.example',
    ]);
  });

  it('follows a relative redirect and upgrades an http redirect', async () => {
    const { deps } = network({
      'https://recipes.example/a': redirect('/b'),
      'https://recipes.example/b': redirect('http://recipes.example/c', 301),
      'https://recipes.example/c': html(),
    });
    const result = await fetchRecipePage('https://recipes.example/a', deps);
    expect(result).toMatchObject({ ok: true, finalUrl: 'https://recipes.example/c' });
  });

  it.each([307, 308, 301, 302, 303])('follows status %d', async (status) => {
    const { deps } = network({
      'https://recipes.example/a': redirect('/b', status),
      'https://recipes.example/b': html(),
    });
    expect((await fetchRecipePage('https://recipes.example/a', deps)).ok).toBe(true);
  });

  it('follows three redirects and stops at a fourth', async () => {
    const chain = {
      'https://recipes.example/1': redirect('/2'),
      'https://recipes.example/2': redirect('/3'),
      'https://recipes.example/3': redirect('/4'),
      'https://recipes.example/4': html(),
    };
    expect((await fetchRecipePage('https://recipes.example/1', network(chain).deps)).ok).toBe(true);

    const longer = { ...chain, 'https://recipes.example/4': redirect('/5') };
    const { deps, fetchMock } = network({ ...longer, 'https://recipes.example/5': html() });
    expect(await fetchRecipePage('https://recipes.example/1', deps)).toEqual({
      ok: false,
      failure: { kind: 'too-many-redirects' },
    });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('stops a redirect loop', async () => {
    const { deps } = network({
      'https://recipes.example/a': redirect('/b'),
      'https://recipes.example/b': redirect('/a'),
    });
    expect(await fetchRecipePage('https://recipes.example/a', deps)).toEqual({
      ok: false,
      failure: { kind: 'too-many-redirects' },
    });
  });

  it.each([
    ['an IP literal', 'http://127.0.0.1/admin', 'blocked'],
    ['the metadata address', 'https://169.254.169.254/latest/', 'blocked'],
    ['an IPv6 literal', 'https://[::1]/', 'blocked'],
    ['localhost', 'https://localhost/', 'blocked'],
    ['a .internal name', 'https://db.internal/', 'blocked'],
    ['a protocol-relative localhost', '//localhost/x', 'blocked'],
    ['an address with credentials', 'https://user:pw@recipes.example/', 'invalid-url'],
    ['a non-default port', 'https://recipes.example:8443/', 'invalid-url'],
    ['another scheme', 'ftp://recipes.example/', 'invalid-url'],
    ['a javascript address', 'javascript:alert(1)', 'invalid-url'],
  ])('checks every hop: refuses a redirect to %s', async (_name, location, kind) => {
    const { deps, fetchMock } = network({ 'https://recipes.example/a': redirect(location) });
    const result = await fetchRecipePage('https://recipes.example/a', deps);
    expect(result).toMatchObject({ ok: false, failure: { kind } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('checks the resolved address of a redirect target', async () => {
    const { deps, fetchMock } = network(
      { 'https://recipes.example/a': redirect('https://rebind.example/x') },
      { 'rebind.example': ['192.168.0.10'] },
    );
    expect(await fetchRecipePage('https://recipes.example/a', deps)).toEqual({
      ok: false,
      failure: { kind: 'blocked' },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('refuses a redirect with no location', async () => {
    const { deps } = network({ 'https://recipes.example/a': redirect(null) });
    expect(await fetchRecipePage('https://recipes.example/a', deps)).toEqual({
      ok: false,
      failure: { kind: 'http-error', status: 302 },
    });
  });

  it('honours a smaller redirect limit', async () => {
    const { deps } = network(
      {
        'https://recipes.example/a': redirect('/b'),
        'https://recipes.example/b': html(),
      },
      {},
      { maxRedirects: 0 },
    );
    expect(await fetchRecipePage('https://recipes.example/a', deps)).toEqual({
      ok: false,
      failure: { kind: 'too-many-redirects' },
    });
  });
});

describe('time limit', () => {
  it('has the documented limits', () => {
    expect(FETCH_LIMITS).toEqual({ timeoutMs: 8000, maxBytes: 2 * 1024 * 1024, maxRedirects: 3 });
  });

  const never = (_: string | URL | Request, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('x', 'AbortError')));
    });

  it('gives up on a server that never answers', async () => {
    const deps: FetchDeps = {
      fetch: never as unknown as typeof fetch,
      resolve: async () => [PUBLIC_IP],
      timeoutMs: 30,
    };
    expect(await fetchRecipePage('https://slow.example/', deps)).toEqual({
      ok: false,
      failure: { kind: 'timeout' },
    });
  });

  it('gives up on a name lookup that never answers', async () => {
    const fetchMock = vi.fn();
    const deps: FetchDeps = {
      fetch: fetchMock as unknown as typeof fetch,
      resolve: () => new Promise<string[]>(() => undefined),
      timeoutMs: 30,
    };
    expect(await fetchRecipePage('https://slow.example/', deps)).toEqual({
      ok: false,
      failure: { kind: 'timeout' },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('gives up on a body that stalls', async () => {
    let cancelled = false;
    const stalled = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('<html>'));
      },
      cancel() {
        cancelled = true;
      },
    });
    const { deps } = network(
      {
        'https://slow.example/': new Response(stalled, {
          headers: { 'content-type': 'text/html' },
        }),
      },
      {},
      { timeoutMs: 30 },
    );
    expect(await fetchRecipePage('https://slow.example/', deps)).toEqual({
      ok: false,
      failure: { kind: 'timeout' },
    });
    expect(cancelled).toBe(true);
  });

  it('counts all hops against one limit', async () => {
    const slowHop = () =>
      new Promise<Response>((resolve) => setTimeout(() => resolve(redirect('/next')), 20));
    const { deps } = network(
      {
        'https://slow.example/a': slowHop,
        'https://slow.example/next': slowHop,
      },
      {},
      { timeoutMs: 50, maxRedirects: 10 },
    );
    const result = await fetchRecipePage('https://slow.example/a', deps);
    expect(result).toMatchObject({ ok: false });
  });
});

describe('size limit', () => {
  const stream = (chunkCount: number, chunkSize: number, onPull?: () => void) => {
    let sent = 0;
    return new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          if (sent >= chunkCount) return controller.close();
          sent += 1;
          onPull?.();
          controller.enqueue(new Uint8Array(chunkSize).fill(0x61));
        },
      },
      { highWaterMark: 0 },
    );
  };
  const htmlStream = (body: ReadableStream<Uint8Array>, headers: Record<string, string> = {}) =>
    new Response(body, { headers: { 'content-type': 'text/html', ...headers } });

  it('refuses a page whose declared size is over the limit, without reading it', async () => {
    let pulled = 0;
    const { deps } = network({
      'https://big.example/': htmlStream(
        stream(10, 1024, () => (pulled += 1)),
        { 'content-length': String(FETCH_LIMITS.maxBytes + 1) },
      ),
    });
    expect(await fetchRecipePage('https://big.example/', deps)).toEqual({
      ok: false,
      failure: { kind: 'too-large' },
    });
    expect(pulled).toBe(0);
  });

  it('stops reading a page that grows past the limit and has no declared size', async () => {
    let pulled = 0;
    const { deps } = network(
      {
        'https://big.example/': htmlStream(stream(1000, 1024, () => (pulled += 1))),
      },
      {},
      { maxBytes: 10 * 1024 },
    );
    expect(await fetchRecipePage('https://big.example/', deps)).toEqual({
      ok: false,
      failure: { kind: 'too-large' },
    });
    // Reading stopped soon after the limit, far short of the 1000 chunks offered.
    expect(pulled).toBeLessThan(20);
  });

  it('stops a page that lies about its size', async () => {
    const { deps } = network(
      {
        'https://big.example/': htmlStream(stream(100, 1024), { 'content-length': '10' }),
      },
      {},
      { maxBytes: 4096 },
    );
    expect(await fetchRecipePage('https://big.example/', deps)).toEqual({
      ok: false,
      failure: { kind: 'too-large' },
    });
  });

  it('accepts a page of exactly the limit', async () => {
    const { deps } = network(
      { 'https://big.example/': htmlStream(stream(4, 1024)) },
      {},
      { maxBytes: 4096 },
    );
    const result = await fetchRecipePage('https://big.example/', deps);
    expect(result.ok && result.html).toHaveLength(4096);
  });

  it('accepts an empty body', async () => {
    const { deps } = network({
      'https://big.example/': new Response(null, { headers: { 'content-type': 'text/html' } }),
    });
    expect(await fetchRecipePage('https://big.example/', deps)).toMatchObject({
      ok: true,
      html: '',
    });
  });
});

describe('content type', () => {
  it.each([
    ['application/json'],
    ['text/plain'],
    ['image/png'],
    ['application/pdf'],
    ['text/xml'],
    ['application/octet-stream'],
    ['text/htmlx'],
    [''],
  ])('refuses %j', async (type) => {
    const headers: Record<string, string> = type === '' ? {} : { 'content-type': type };
    const { deps } = network({
      'https://recipes.example/x': new Response('{}', { status: 200, headers }),
    });
    expect(await fetchRecipePage('https://recipes.example/x', deps)).toEqual({
      ok: false,
      failure: { kind: 'not-html' },
    });
  });

  it('is not case sensitive', async () => {
    const { deps } = network({
      'https://recipes.example/x': html(PAGE, 'TEXT/HTML; Charset=UTF-8'),
    });
    expect((await fetchRecipePage('https://recipes.example/x', deps)).ok).toBe(true);
  });
});

describe('http errors and network errors', () => {
  it.each([400, 401, 403, 404, 410, 429, 500, 503, 304, 300])(
    'reports status %d',
    async (status) => {
      const { deps } = network({
        'https://recipes.example/x': new Response(status === 304 ? null : 'nope', { status }),
      });
      expect(await fetchRecipePage('https://recipes.example/x', deps)).toEqual({
        ok: false,
        failure: { kind: 'http-error', status },
      });
    },
  );

  it('reports a failed connection as unreachable', async () => {
    const deps: FetchDeps = {
      fetch: (() => Promise.reject(new TypeError('fetch failed'))) as unknown as typeof fetch,
      resolve: async () => [PUBLIC_IP],
    };
    expect(await fetchRecipePage('https://down.example/', deps)).toEqual({
      ok: false,
      failure: { kind: 'unreachable' },
    });
  });

  it('never puts page text in a failure', async () => {
    const { deps } = network({
      'https://recipes.example/x': new Response('<secret>', { status: 500 }),
    });
    const result = await fetchRecipePage('https://recipes.example/x', deps);
    expect(JSON.stringify(result)).not.toContain('secret');
  });
});
