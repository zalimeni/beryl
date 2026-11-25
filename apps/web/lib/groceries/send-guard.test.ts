import { describe, expect, it } from 'vitest';
import { createSendGuard } from './send-guard';

describe('createSendGuard', () => {
  it('refuses a second run for the same key while one runs', async () => {
    const guard = createSendGuard();
    let release: () => void = () => {};
    const first = guard.run('a', () => new Promise<string>((r) => (release = () => r('first'))));
    expect(guard.running('a')).toBe(true);
    expect(await guard.run('a', async () => 'second')).toBeNull();
    release();
    expect(await first).toBe('first');
  });

  it.each([
    ['another key runs at once', 'b'],
    ['the same key runs again after the first ends', 'a'],
  ])('%s', async (_name, key) => {
    const guard = createSendGuard();
    await guard.run('a', async () => 1);
    expect(await guard.run(key, async () => 2)).toBe(2);
  });

  it('frees the key when the task throws', async () => {
    const guard = createSendGuard();
    await expect(guard.run('a', () => Promise.reject(new Error('x')))).rejects.toThrow('x');
    expect(guard.running('a')).toBe(false);
    expect(await guard.run('a', async () => 'ok')).toBe('ok');
  });
});
