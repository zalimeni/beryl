import { describe, expect, it, vi } from 'vitest';
import { keepScreenAwake, type WakeLockEnv, type WakeLockSentinelLike } from './wake-lock';

function fakeEnv(options: { request?: () => Promise<WakeLockSentinelLike> } = {}) {
  const listeners = new Set<() => void>();
  const sentinels: Array<WakeLockSentinelLike & { released: boolean }> = [];
  const request = vi.fn(
    options.request ??
      (async () => {
        const sentinel = {
          released: false,
          release: vi.fn(async () => {
            sentinel.released = true;
          }),
        };
        sentinels.push(sentinel);
        return sentinel;
      }),
  );
  const doc = {
    visibilityState: 'visible',
    addEventListener: (_type: 'visibilitychange', listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: 'visibilitychange', listener: () => void) =>
      listeners.delete(listener),
  };
  const env: WakeLockEnv = { wakeLock: { request }, document: doc };
  const show = (state: string) => {
    doc.visibilityState = state;
    for (const listener of [...listeners]) listener();
  };
  return { env, request, sentinels, listeners, show };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('keepScreenAwake', () => {
  it.each([
    ['there is no environment', null],
    ['the browser has no wake lock', { document: fakeEnv().env.document }],
  ])('does nothing when %s', (_name, env) => {
    expect(() => keepScreenAwake(env)()).not.toThrow();
  });

  it('asks for the lock and releases it when done', async () => {
    const { env, request, sentinels, listeners } = fakeEnv();
    const stop = keepScreenAwake(env);
    await settle();
    expect(request).toHaveBeenCalledWith('screen');
    expect(sentinels).toHaveLength(1);
    stop();
    expect(sentinels[0]?.release).toHaveBeenCalledTimes(1);
    expect(listeners.size).toBe(0);
    stop();
    expect(sentinels[0]?.release).toHaveBeenCalledTimes(1);
  });

  it('asks again when the page becomes visible after the browser dropped the lock', async () => {
    const { env, request, sentinels, show } = fakeEnv();
    keepScreenAwake(env);
    await settle();
    show('hidden');
    sentinels[0]!.released = true;
    show('visible');
    await settle();
    expect(request).toHaveBeenCalledTimes(2);
    expect(sentinels).toHaveLength(2);
  });

  it.each([
    ['the page is hidden', 'hidden'],
    ['the lock is still held', 'visible'],
  ])('does not ask again when %s', async (_name, state) => {
    const { env, request, show } = fakeEnv();
    keepScreenAwake(env);
    await settle();
    show(state);
    await settle();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('does not ask again after release', async () => {
    const { env, request, show } = fakeEnv();
    const stop = keepScreenAwake(env);
    await settle();
    stop();
    show('visible');
    await settle();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('releases a lock that arrives after release was called', async () => {
    const { env, sentinels } = fakeEnv();
    const stop = keepScreenAwake(env);
    stop();
    await settle();
    expect(sentinels[0]?.release).toHaveBeenCalledTimes(1);
  });

  it('stays quiet when the request is refused', async () => {
    const { env, show } = fakeEnv({ request: () => Promise.reject(new Error('refused')) });
    const stop = keepScreenAwake(env);
    await settle();
    show('visible');
    await settle();
    expect(() => stop()).not.toThrow();
  });
});
