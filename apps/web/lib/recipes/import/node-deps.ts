// The Node side of the page fetch: the real network, handed to the guarded
// fetch in `@beryl/core`. The guard and the fetch live there, shared with the
// recipes Edge Function, so there is one copy of that code to keep right.
//
// This file must only run on the server. It has no `server-only` import so
// that tests can load it, but it uses `node:dns`, which a browser bundle
// cannot include. Only the import server actions reach it.

import { lookup } from 'node:dns/promises';
import type { FetchDeps } from '@beryl/core';

export const defaultDeps: FetchDeps = {
  // Never cache: the core copy passes no `cache` option, because Deno and
  // plain Node keep no HTTP cache, but Next.js can cache a server fetch.
  fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }),
  // Every A and AAAA answer, in the order the system resolver gives. A
  // failed lookup throws, and the core fetch treats a throw as unreachable.
  resolve: async (hostname) => {
    const answers = await lookup(hostname, { all: true, verbatim: true });
    return answers.map((answer) => answer.address);
  },
};
