import { describe, expect, it } from 'vitest';
import { bypassHeadersFor } from './bypass';

const base = 'https://beryl-git-x.vercel.app';
const headers = {
  'x-vercel-protection-bypass': 's3cret',
  'x-vercel-set-bypass-cookie': 'true',
};

describe('bypassHeadersFor', () => {
  it.each([
    ['same origin page', `${base}/recipes`, 's3cret', headers],
    ['same origin with query', `${base}/a?b=1`, 's3cret', headers],
    ['supabase picture', 'https://abc.supabase.co/storage/v1/object/x.jpg', 's3cret', {}],
    ['other port', 'https://beryl-git-x.vercel.app:8443/', 's3cret', {}],
    ['other scheme', 'http://beryl-git-x.vercel.app/', 's3cret', {}],
    ['lookalike host', 'https://beryl-git-x.vercel.app.evil.test/', 's3cret', {}],
    ['no secret', `${base}/`, undefined, {}],
    ['empty secret', `${base}/`, '', {}],
    ['unparseable url', 'not a url', 's3cret', {}],
    ['default port written out', 'https://beryl-git-x.vercel.app:443/', 's3cret', headers],
    ['uppercase host', 'https://BERYL-GIT-X.vercel.app/', 's3cret', headers],
    ['userinfo, same host', 'https://user@beryl-git-x.vercel.app/', 's3cret', headers],
    ['userinfo spoofing the host', 'https://beryl-git-x.vercel.app@evil.test/', 's3cret', {}],
    ['trailing dot host', 'https://beryl-git-x.vercel.app./', 's3cret', {}],
    ['data url', 'data:text/plain,hello', 's3cret', {}],
    ['blob url', 'blob:https://beryl-git-x.vercel.app/1234', 's3cret', {}],
    ['about:blank', 'about:blank', 's3cret', {}],
  ])('%s', (_name, url, secret, expected) => {
    expect(bypassHeadersFor(url, base, secret)).toEqual(expected);
  });

  it.each([
    ['data base', 'data:text/plain,hello', 'data:text/plain,hello'],
    ['about base', 'about:blank', 'about:blank'],
    ['blob base', 'blob:https://x.test/1', 'blob:https://x.test/1'],
    ['ftp base', 'ftp://x.test/', 'ftp://x.test/a'],
    ['unparseable base', 'nope', 'https://x.test/'],
  ])('sends nothing for a non-http base: %s', (_name, badBase, url) => {
    expect(bypassHeadersFor(url, badBase, 's3cret')).toEqual({});
  });
});
