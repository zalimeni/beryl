import { describe, expect, it, vi } from 'vitest';
import { createWakeLock, type WakeLockStatus } from './wake-lock';

function fakeDoc() {
  let listener: (() => void) | null = null;
  const doc = {
    visibilityState: 'visible',
    addEventListener: (_: 'visibilitychange', fn: () => void) => {
      listener = fn;
    },
    removeEventListener: () => {
      listener = null;
    },
  };
  return {
    doc,
    show: () => {
      doc.visibilityState = 'visible';
      listener?.();
    },
    hasListener: () => listener !== null,
  };
}

function fakeSentinel() {
  let onRelease: (() => void) | null = null;
  return {
    release: vi.fn(async () => {
      onRelease?.();
    }),
    addEventListener: (_: 'release', fn: () => void) => {
      onRelease = fn;
    },
    // The browser drops the lock when the page is hidden.
    drop: () => onRelease?.(),
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('createWakeLock', () => {
  it('holds a screen lock and releases it on stop', async () => {
    const sentinel = fakeSentinel();
    const request = vi.fn(async () => sentinel);
    const seen: WakeLockStatus[] = [];
    const { doc, hasListener } = fakeDoc();
    const lock = createWakeLock((s) => seen.push(s), { wakeLock: { request } }, doc);
    lock.start();
    await flush();
    expect(request).toHaveBeenCalledWith('screen');
    expect(seen).toEqual(['held']);
    lock.stop();
    expect(sentinel.release).toHaveBeenCalledTimes(1);
    expect(hasListener()).toBe(false);
  });

  it('asks again when the page is visible after the lock was dropped', async () => {
    const first = fakeSentinel();
    const second = fakeSentinel();
    const request = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    const { doc, show } = fakeDoc();
    const lock = createWakeLock(() => undefined, { wakeLock: { request } }, doc);
    lock.start();
    await flush();
    show();
    await flush();
    expect(request).toHaveBeenCalledTimes(1); // still held, no second request
    first.drop();
    show();
    await flush();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('reports unsupported when the API is missing', () => {
    const seen: WakeLockStatus[] = [];
    const { doc } = fakeDoc();
    createWakeLock((s) => seen.push(s), {}, doc).start();
    expect(seen).toEqual(['unsupported']);
  });

  it('reports refused when the request fails', async () => {
    const seen: WakeLockStatus[] = [];
    const request = vi.fn(async () => {
      throw new Error('NotAllowedError');
    });
    const { doc } = fakeDoc();
    createWakeLock((s) => seen.push(s), { wakeLock: { request } }, doc).start();
    await flush();
    expect(seen).toEqual(['refused']);
  });

  it('releases a lock that arrives after stop', async () => {
    const sentinel = fakeSentinel();
    const seen: WakeLockStatus[] = [];
    const { doc } = fakeDoc();
    const lock = createWakeLock(
      (s) => seen.push(s),
      { wakeLock: { request: async () => sentinel } },
      doc,
    );
    lock.start();
    lock.stop();
    await flush();
    expect(sentinel.release).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([]);
  });
});
