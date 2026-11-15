import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { capture, writeOutputs, type Deps, type Status } from './capture';
import { NO_RECIPE_PAGE, PROSE_WORDS, RECIPE_PAGE } from './fixtures';
import { isAllowed } from './robots';

type Handler = (url: URL, init?: RequestInit) => Response | Promise<Response>;

function mockFetch(handler: Handler): { fn: Deps['fetchFn']; calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    fn: async (url, init) => {
      calls.push(url);
      return handler(new URL(url), init);
    },
  };
}

const html = (body: string, init?: ResponseInit): Response =>
  new Response(body, { status: 200, headers: { 'content-type': 'text/html' }, ...init });

function deps(fetchFn: Deps['fetchFn'], log: Deps['log'] = () => {}): Deps {
  return { fetchFn, sleep: async () => {}, log, random: () => 0.5, pauseMs: 0 };
}

const entry = (url: string, category = 'us-blog', style = 'soup') => ({ url, category, style });

describe('robots.txt rules', () => {
  const robots =
    'User-agent: *\nDisallow: /private\nAllow: /private/ok\n\nUser-agent: BadBot\nDisallow: /';

  it('applies the longest matching rule', () => {
    expect(isAllowed(robots, '/recipes/a')).toBe(true);
    expect(isAllowed(robots, '/private/x')).toBe(false);
    expect(isAllowed(robots, '/private/ok/x')).toBe(true);
  });

  it('prefers the group that names this tool', () => {
    const text = 'User-agent: BerylFixtureCapture\nDisallow: /\n\nUser-agent: *\nDisallow:';
    expect(isAllowed(text, '/anything')).toBe(false);
  });

  it('reads wildcards and end anchors', () => {
    const text = 'User-agent: *\nDisallow: /*.pdf$\nDisallow: /a*/b';
    expect(isAllowed(text, '/x/file.pdf')).toBe(false);
    expect(isAllowed(text, '/x/file.pdf.html')).toBe(true);
    expect(isAllowed(text, '/aXX/b')).toBe(false);
  });

  it('allows everything when Disallow is empty', () => {
    expect(isAllowed('User-agent: *\nDisallow:', '/x')).toBe(true);
  });
});

describe('capture', () => {
  afterEach(() => vi.restoreAllMocks());

  it('skips a page that robots.txt disallows, without requesting it', async () => {
    const { fn, calls } = mockFetch((url) =>
      url.pathname === '/robots.txt' ? html('User-agent: *\nDisallow: /r/') : html(RECIPE_PAGE),
    );
    const result = await capture([entry('https://a.test/r/one')], deps(fn));
    expect(result.summary.byStatus).toEqual({ 'robots-disallowed': 1 });
    expect(calls).toEqual(['https://a.test/robots.txt']);
  });

  it('treats a robots.txt fetch error as disallow, and a 404 as no rules', async () => {
    const broken = mockFetch((url) =>
      url.pathname === '/robots.txt' ? new Response('', { status: 503 }) : html(RECIPE_PAGE),
    );
    const one = await capture([entry('https://a.test/r')], deps(broken.fn));
    expect(one.summary.byStatus).toEqual({ 'robots-disallowed': 1 });

    const thrown = mockFetch((url) => {
      if (url.pathname === '/robots.txt') throw new Error('network down');
      return html(RECIPE_PAGE);
    });
    const two = await capture([entry('https://a.test/r')], deps(thrown.fn));
    expect(two.summary.byStatus).toEqual({ 'robots-disallowed': 1 });

    const missing = mockFetch((url) =>
      url.pathname === '/robots.txt' ? new Response('', { status: 404 }) : html(RECIPE_PAGE),
    );
    const three = await capture([entry('https://a.test/r')], deps(missing.fn));
    expect(three.summary.byStatus).toEqual({ ok: 1 });
  });

  it('reads one host at most twice, and asks for one page per entry', async () => {
    const { fn, calls } = mockFetch((url) =>
      url.pathname === '/robots.txt' ? new Response('', { status: 404 }) : html(RECIPE_PAGE),
    );
    const result = await capture(
      [entry('https://a.test/1'), entry('https://www.a.test/2'), entry('https://a.test/3')],
      deps(fn),
    );
    expect(result.summary.byStatus).toEqual({ ok: 2, 'host-limit': 1 });
    expect(calls.filter((c) => !c.endsWith('/robots.txt'))).toHaveLength(2);
  });

  it('sleeps between requests', async () => {
    const sleep = vi.fn(async () => {});
    const { fn } = mockFetch((url) =>
      url.pathname === '/robots.txt' ? new Response('', { status: 404 }) : html(RECIPE_PAGE),
    );
    await capture([entry('https://a.test/1'), entry('https://b.test/1')], {
      ...deps(fn),
      sleep,
      pauseMs: 3000,
    });
    expect(sleep).toHaveBeenCalledWith(3000);
  });

  it('follows same-site redirects only, at most three', async () => {
    const { fn } = mockFetch((url) => {
      if (url.pathname === '/robots.txt') return new Response('', { status: 404 });
      const hop = /^\/hop([0-3])$/.exec(url.pathname);
      if (url.pathname === '/away') {
        return new Response('', { status: 302, headers: { location: 'https://other.test/x' } });
      }
      if (hop) {
        return new Response('', {
          status: 302,
          headers: { location: `/hop${Number(hop[1]) + 1}` },
        });
      }
      return html(RECIPE_PAGE);
    });
    const result = await capture(
      [entry('https://a.test/away'), entry('https://b.test/hop0'), entry('https://c.test/hop1')],
      deps(fn),
    );
    // away leaves the site. hop0 needs four redirects. hop1 needs three.
    expect(result.summary.byCategory['us-blog']).toEqual({ 'fetch-failed': 2, ok: 1 });
  });

  it('reports pages that are too large, missing a recipe, or failing', async () => {
    const big = 'x'.repeat(2 * 1024 * 1024 + 10);
    const { fn } = mockFetch((url) => {
      if (url.pathname === '/robots.txt') return new Response('', { status: 404 });
      if (url.hostname === 'big.test') return html(big);
      if (url.hostname === 'none.test') return html(NO_RECIPE_PAGE);
      return new Response('', { status: 500 });
    });
    const result = await capture(
      [entry('https://big.test/'), entry('https://none.test/'), entry('https://bad.test/')],
      deps(fn),
    );
    expect(result.summary.byStatus).toEqual({ 'too-large': 1, 'no-recipe': 1, 'fetch-failed': 1 });
  });

  it('sends no cookies and an honest user agent', async () => {
    const seen: RequestInit[] = [];
    const { fn } = mockFetch((url, init) => {
      if (init) seen.push(init);
      return url.pathname === '/robots.txt' ? new Response('', { status: 404 }) : html(RECIPE_PAGE);
    });
    await capture([entry('https://a.test/1')], deps(fn));
    expect(seen.length).toBe(2);
    for (const init of seen) {
      const headers = init.headers as Record<string, string>;
      expect(headers['user-agent']).toMatch(/^BerylFixtureCapture\//);
      expect(Object.keys(headers)).not.toContain('cookie');
      expect(init.credentials).toBe('omit');
      expect(init.redirect).toBe('manual');
    }
  });

  it('rejects bad entries', async () => {
    const { fn, calls } = mockFetch(() => html(RECIPE_PAGE));
    const result = await capture(
      [
        entry('http://localhost/x'),
        entry('https://10.0.0.1/x'),
        entry('https://a.test:8443/x'),
        entry('https://u:p@a.test/x'),
        entry('https://a.test/x', 'Big Site Name'),
        'nope',
      ],
      deps(fn),
    );
    expect(result.summary.byStatus).toEqual({ 'invalid-entry': 6 });
    expect(calls).toEqual([]);
  });

  it('outputs lines with only category and style, shuffled and without duplicates', async () => {
    const { fn } = mockFetch((url) =>
      url.pathname === '/robots.txt' ? new Response('', { status: 404 }) : html(RECIPE_PAGE),
    );
    const result = await capture(
      [entry('https://a.test/1', 'baking', 'cake'), entry('https://b.test/1', 'uk-metric', 'soup')],
      deps(fn),
    );
    // Both pages hold the same three lines, so the duplicates collapse.
    expect(result.lines).toHaveLength(3);
    expect(result.structures).toHaveLength(2);
    for (const line of result.lines) {
      expect(Object.keys(line).sort()).toEqual(['category', 'raw', 'style', 'text']);
    }
    const raws = result.lines.map((l) => l.raw);
    expect(raws).toContain('3 &frac12; tbsp wumbo butter');
    expect(result.lines.find((l) => l.raw.includes('&frac12;'))?.text).toBe(
      '3 ½ tbsp wumbo butter',
    );
  });

  it('drops ingredient lines that hold an address', async () => {
    const page = RECIPE_PAGE.replace(
      '3 &frac12; tbsp wumbo butter',
      'see www.sauce.test for sauce',
    );
    const { fn } = mockFetch((url) =>
      url.pathname === '/robots.txt' ? new Response('', { status: 404 }) : html(page),
    );
    const result = await capture([entry('https://a.test/1')], deps(fn));
    expect(result.lines).toHaveLength(2);
  });

  it('writes the three outputs and none of the page text', async () => {
    const { fn } = mockFetch((url) =>
      url.pathname === '/robots.txt' ? new Response('', { status: 404 }) : html(RECIPE_PAGE),
    );
    const result = await capture([entry('https://a.test/1')], deps(fn));
    const dir = join(mkdtempSync(join(tmpdir(), 'capture-')), 'captured');
    writeOutputs(dir, result);
    expect(readdirSync(dir).sort()).toEqual([
      'ingredient-lines.json',
      'structures',
      'summary.json',
    ]);
    expect(readdirSync(join(dir, 'structures'))).toEqual(['01.html']);
    const everything = [
      readFileSync(join(dir, 'summary.json'), 'utf8'),
      readFileSync(join(dir, 'structures', '01.html'), 'utf8'),
    ].join('\n');
    for (const word of PROSE_WORDS)
      expect(everything.toLowerCase()).not.toContain(word.toLowerCase());
    expect(everything).not.toMatch(/a\.test|quillon/i);
    const summary = JSON.parse(readFileSync(join(dir, 'summary.json'), 'utf8')) as object;
    expect(summary).toEqual({
      entries: 1,
      byStatus: { ok: 1 },
      byCategory: { 'us-blog': { ok: 1 } },
      ingredientLines: 3,
      structures: 1,
    });
  });

  it('logs only an index, a category, and a status', async () => {
    const console_ = vi.spyOn(console, 'log').mockImplementation(() => {});
    const logged: [number, string, Status][] = [];
    const { fn } = mockFetch((url) => {
      if (url.pathname === '/robots.txt') return new Response('', { status: 404 });
      if (url.hostname === 'none.test') return html(NO_RECIPE_PAGE);
      if (url.hostname === 'down.test')
        throw new Error('connect failed for https://down.test/secret');
      return html(RECIPE_PAGE);
    });
    await capture(
      [
        entry('https://a.test/secret-path'),
        entry('https://none.test/secret-path'),
        entry('https://down.test/secret-path'),
      ],
      deps(fn, (index, category, status) => logged.push([index, category, status])),
    );
    expect(logged).toEqual([
      [0, 'us-blog', 'ok'],
      [1, 'us-blog', 'no-recipe'],
      [2, 'us-blog', 'fetch-failed'],
    ]);
    const output = JSON.stringify([
      logged,
      console_.mock.calls,
      vi.mocked(console.error).mock?.calls,
    ]);
    expect(output).not.toMatch(/a\.test|none\.test|down\.test|secret|Quillon|Zorblax/);
  });
});
