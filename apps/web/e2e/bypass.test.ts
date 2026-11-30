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
  ])('%s', (_name, url, secret, expected) => {
    expect(bypassHeadersFor(url, base, secret)).toEqual(expected);
  });
});
