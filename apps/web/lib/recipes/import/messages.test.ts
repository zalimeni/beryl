import { describe, expect, it } from 'vitest';
import type { FetchFailure } from './fetch-page';
import {
  describeFetchFailure,
  NO_RECIPE_MESSAGE,
  PARTIAL_FLAG,
  PAYWALLED_MESSAGE,
  TIMES_REMINDER,
} from './messages';

const failures: FetchFailure[] = [
  { kind: 'invalid-url', detail: 'invalid-url' },
  { kind: 'invalid-url', detail: 'bad-scheme' },
  { kind: 'invalid-url', detail: 'credentials' },
  { kind: 'invalid-url', detail: 'bad-port' },
  { kind: 'blocked' },
  { kind: 'timeout' },
  { kind: 'too-large' },
  { kind: 'not-html' },
  { kind: 'http-error', status: 404 },
  { kind: 'http-error', status: 410 },
  { kind: 'http-error', status: 403 },
  { kind: 'http-error', status: 429 },
  { kind: 'http-error', status: 500 },
  { kind: 'http-error', status: 418 },
  { kind: 'too-many-redirects' },
  { kind: 'unreachable' },
];

describe('describeFetchFailure', () => {
  it.each(failures)('gives a short plain sentence for %j', (failure) => {
    const message = describeFetchFailure(failure);
    expect(message.length).toBeGreaterThan(10);
    expect(message.length).toBeLessThan(160);
    expect(message).toMatch(/[.]$/);
    // Plain words only: no markup and no leaked codes except the status.
    expect(message).not.toMatch(/[<>{}]/);
  });

  it('gives each kind its own message', () => {
    const messages = failures.map(describeFetchFailure);
    expect(new Set(messages).size).toBe(messages.length);
  });

  it.each([
    [{ kind: 'timeout' }, /too long/],
    [{ kind: 'too-large' }, /too large/],
    [{ kind: 'not-html' }, /not a web page/],
    [{ kind: 'blocked' }, /cannot read pages at that address/],
    [{ kind: 'http-error', status: 404 }, /not found.*404/],
    [{ kind: 'http-error', status: 503 }, /problem.*503/],
    [{ kind: 'invalid-url', detail: 'credentials' }, /user name and password/],
    [{ kind: 'invalid-url', detail: 'bad-port' }, /port/],
    [{ kind: 'invalid-url', detail: 'bad-scheme' }, /https/],
  ] as [FetchFailure, RegExp][])('explains %j', (failure, pattern) => {
    expect(describeFetchFailure(failure)).toMatch(pattern);
  });

  it('has a message for a page with no recipe data, and a times reminder', () => {
    expect(NO_RECIPE_MESSAGE).toBe('This page has no recipe data we can read.');
    expect(TIMES_REMINDER).toMatch(/Check the times/);
    expect(TIMES_REMINDER).toMatch(/Unattended minutes is left empty/);
  });

  it('has plain messages for a paywalled page and a preview-only recipe', () => {
    expect(PAYWALLED_MESSAGE).toBe(
      'This recipe is behind a paywall, so we cannot read it. Add it by hand, or use a page that shows the whole recipe.',
    );
    expect(PARTIAL_FLAG).toBe('This recipe may be incomplete: the site shows only a preview.');
  });
});
