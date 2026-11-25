import { describe, expect, it, vi } from 'vitest';
import { fetchRecipeImage } from './fetch-image';
import type { FetchDeps } from './fetch-page';
import { MAX_IMAGE_BYTES } from './sniff-image';

const PUBLIC_IP = '93.184.216.34';
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
const GIF = new TextEncoder().encode('GIF89a....');
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>');

type Reply = Response | (() => Response | Promise<Response>);

function network(
  replies: Record<string, Reply>,
  dns: Record<string, string[]> = {},
  options: Partial<FetchDeps> = {},
) {
  const fetchMock = vi.fn<typeof fetch>(async (input) => {
    const reply = replies[String(input)];
    if (reply === undefined) throw new Error(`no reply for ${String(input)}`);
    return typeof reply === 'function' ? reply() : reply;
  });
  const deps: FetchDeps = {
    fetch: fetchMock as unknown as typeof fetch,
    resolve: async (hostname) => dns[hostname] ?? [PUBLIC_IP],
    ...options,
  };
  return { deps, fetchMock };
}

const image = (
  body: Uint8Array,
  type: string | null = 'image/jpeg',
  extra: Record<string, string> = {},
) =>
  new Response(body, {
    status: 200,
    headers: { ...(type === null ? {} : { 'content-type': type }), ...extra },
  });
const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });

const URL1 = 'https://cdn.example/a.jpg';

describe('a normal fetch', () => {
  it.each([
    ['a JPEG', JPEG, 'image/jpeg', 'image/jpeg'],
    ['a PNG', PNG, 'image/png', 'image/png'],
    ['a JPEG labelled octet-stream', JPEG, 'application/octet-stream', 'image/jpeg'],
    ['a JPEG with no content type', JPEG, null, 'image/jpeg'],
    ['a PNG labelled as a JPEG (the bytes decide)', PNG, 'image/jpeg', 'image/png'],
  ])('reads %s', async (_name, body, label, expected) => {
    const { deps } = network({ [URL1]: image(body, label) });
    const result = await fetchRecipeImage(URL1, deps);
    expect(result).toMatchObject({ ok: true, type: expected, finalUrl: URL1 });
    expect(result.ok && result.bytes.length).toBe(body.length);
  });

  it('sends a plain request: manual redirects, no credentials, no referrer, an image Accept', async () => {
    const { deps, fetchMock } = network({ [URL1]: image(JPEG) });
    await fetchRecipeImage(URL1, deps);
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(init.redirect).toBe('manual');
    expect(init.credentials).toBe('omit');
    expect(init.referrerPolicy).toBe('no-referrer');
    const headers = init.headers as Record<string, string>;
    expect(headers.accept).toContain('image/webp');
    expect(Object.keys(headers).map((name) => name.toLowerCase())).not.toContain('cookie');
  });
});

describe('what is refused', () => {
  it.each([
    ['a GIF', GIF, 'image/gif'],
    ['an SVG labelled image/svg+xml', SVG, 'image/svg+xml'],
    ['an SVG labelled image/png', SVG, 'image/png'],
    ['text labelled image/jpeg', new TextEncoder().encode('not a picture'), 'image/jpeg'],
    [
      'an HTML page labelled octet-stream',
      new TextEncoder().encode('<html>'),
      'application/octet-stream',
    ],
    ['an empty body', new Uint8Array(), 'image/jpeg'],
  ])('%s', async (_name, body, label) => {
    const { deps } = network({ [URL1]: image(body, label) });
    expect(await fetchRecipeImage(URL1, deps)).toEqual({
      ok: false,
      failure: { kind: 'not-image' },
    });
  });

  it.each([
    'text/html',
    'text/html; charset=utf-8',
    'application/json',
    'application/pdf',
    'video/mp4',
  ])('a declared type of %s is refused before the body is read', async (label) => {
    const body = new Response(JPEG, { status: 200, headers: { 'content-type': label } });
    const cancel = vi.spyOn(body.body!, 'cancel');
    const { deps } = network({ [URL1]: body });
    const result = await fetchRecipeImage(URL1, deps);
    // video/mp4 is not image/*, so it is refused as well.
    expect(result).toEqual({ ok: false, failure: { kind: 'not-image' } });
    expect(cancel).toHaveBeenCalled();
  });

  it('refuses a body over 5 MB by its declared length, without reading it', async () => {
    const { deps } = network({
      [URL1]: image(JPEG, 'image/jpeg', { 'content-length': String(MAX_IMAGE_BYTES + 1) }),
    });
    expect(await fetchRecipeImage(URL1, deps)).toEqual({
      ok: false,
      failure: { kind: 'too-large' },
    });
  });

  it('refuses a body over 5 MB that did not declare its length', async () => {
    const big = new Uint8Array(MAX_IMAGE_BYTES + 1);
    big.set(JPEG);
    const { deps } = network({ [URL1]: image(big) });
    expect(await fetchRecipeImage(URL1, deps)).toEqual({
      ok: false,
      failure: { kind: 'too-large' },
    });
  });

  it('accepts a body of exactly 5 MB', async () => {
    const exact = new Uint8Array(MAX_IMAGE_BYTES);
    exact.set(JPEG);
    const { deps } = network({ [URL1]: image(exact) });
    expect(await fetchRecipeImage(URL1, deps)).toMatchObject({ ok: true });
  });

  it('does not let a caller raise the limit above 5 MB', async () => {
    const big = new Uint8Array(MAX_IMAGE_BYTES + 1);
    big.set(JPEG);
    const { deps } = network({ [URL1]: image(big) }, {}, { maxBytes: 50 * 1024 * 1024 });
    expect(await fetchRecipeImage(URL1, deps)).toEqual({
      ok: false,
      failure: { kind: 'too-large' },
    });
  });

  it('honours a smaller limit', async () => {
    const { deps } = network({ [URL1]: image(JPEG) }, {}, { maxBytes: 4 });
    expect(await fetchRecipeImage(URL1, deps)).toEqual({
      ok: false,
      failure: { kind: 'too-large' },
    });
  });

  it('refuses a server error', async () => {
    const { deps } = network({ [URL1]: new Response('no', { status: 404 }) });
    expect(await fetchRecipeImage(URL1, deps)).toEqual({
      ok: false,
      failure: { kind: 'http-error', status: 404 },
    });
  });

  it('times out on a body that never ends', async () => {
    const stuck = () =>
      new Response(new ReadableStream({ pull: () => new Promise(() => undefined) }), {
        status: 200,
        headers: { 'content-type': 'image/jpeg' },
      });
    const { deps } = network({ [URL1]: stuck }, {}, { timeoutMs: 30 });
    expect(await fetchRecipeImage(URL1, deps)).toEqual({ ok: false, failure: { kind: 'timeout' } });
  });
});

describe('private addresses are never fetched', () => {
  it.each([
    ['an IP literal', 'https://127.0.0.1/a.jpg'],
    ['an IPv6 literal', 'https://[::1]/a.jpg'],
    ['the metadata address', 'https://169.254.169.254/latest/meta-data'],
    ['localhost', 'https://localhost/a.jpg'],
    ['a .internal name', 'https://db.internal/a.jpg'],
    ['a name with no dot', 'https://intranet/a.jpg'],
    ['a name with credentials', 'https://user:pw@cdn.example/a.jpg'],
    ['a name with a port', 'https://cdn.example:8443/a.jpg'],
  ])('%s', async (_name, address) => {
    const { deps, fetchMock } = network({});
    const result = await fetchRecipeImage(address, deps);
    expect(result.ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['a loopback answer', ['127.0.0.1']],
    ['a private answer', ['10.0.0.5']],
    ['a link-local answer', ['169.254.169.254']],
    ['a mapped IPv6 answer', ['::ffff:192.168.1.1']],
    ['one public and one private answer', [PUBLIC_IP, '10.0.0.5']],
  ])('a name that resolves to %s is refused', async (_name, answer) => {
    const { deps, fetchMock } = network({ [URL1]: image(JPEG) }, { 'cdn.example': answer });
    expect(await fetchRecipeImage(URL1, deps)).toEqual({ ok: false, failure: { kind: 'blocked' } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['an IP literal', 'https://127.0.0.1/a.jpg'],
    ['the metadata address', 'http://169.254.169.254/a.jpg'],
    ['localhost', 'https://localhost/a.jpg'],
    ['a relative path to a name that resolves privately', 'https://rebind.example/a.jpg'],
  ])('a redirect to %s is refused and not fetched', async (_name, target) => {
    const { deps, fetchMock } = network(
      { [URL1]: redirect(target), 'https://rebind.example/a.jpg': image(JPEG) },
      { 'rebind.example': ['10.1.1.1'] },
    );
    expect(await fetchRecipeImage(URL1, deps)).toEqual({ ok: false, failure: { kind: 'blocked' } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('follows a redirect to another public host', async () => {
    const { deps } = network({
      [URL1]: redirect('https://other.example/b.jpg'),
      'https://other.example/b.jpg': image(JPEG),
    });
    expect(await fetchRecipeImage(URL1, deps)).toMatchObject({
      ok: true,
      finalUrl: 'https://other.example/b.jpg',
    });
  });

  it('stops after three redirects', async () => {
    const { deps } = network({
      [URL1]: redirect('https://cdn.example/1.jpg'),
      'https://cdn.example/1.jpg': redirect('https://cdn.example/2.jpg'),
      'https://cdn.example/2.jpg': redirect('https://cdn.example/3.jpg'),
      'https://cdn.example/3.jpg': redirect('https://cdn.example/4.jpg'),
      'https://cdn.example/4.jpg': image(JPEG),
    });
    expect(await fetchRecipeImage(URL1, deps)).toEqual({
      ok: false,
      failure: { kind: 'too-many-redirects' },
    });
  });
});
