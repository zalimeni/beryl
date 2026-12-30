import { describe, expect, it } from 'vitest';
import nextConfig from '../../next.config';
import { SIGNED_URL_REUSE_SECONDS, SIGNED_URL_SECONDS } from '../recipes/images/signed-url-cache';
import { CLIENT_CACHE_SECONDS } from './cache';

describe('the client cache', () => {
  it('is set in the Next config', () => {
    expect(nextConfig.experimental?.staleTimes?.dynamic).toBe(CLIENT_CACHE_SECONDS);
  });

  it('keeps a page for a few minutes, not longer', () => {
    expect(CLIENT_CACHE_SECONDS).toBeGreaterThanOrEqual(60);
    expect(CLIENT_CACHE_SECONDS).toBeLessThanOrEqual(300);
  });

  it('is well inside the life of the oldest picture address a page can hold', () => {
    const leftWhenHandedOut = SIGNED_URL_SECONDS - SIGNED_URL_REUSE_SECONDS;
    expect(leftWhenHandedOut).toBeGreaterThanOrEqual(CLIENT_CACHE_SECONDS * 5);
  });
});
