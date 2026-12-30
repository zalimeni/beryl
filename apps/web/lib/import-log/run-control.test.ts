import { describe, expect, it, vi } from 'vitest';
import { WATCH_INTERVAL_MS } from './progress';
import { createRunControl, watchRuns, type WatchEnv } from './run-control';

describe('createRunControl', () => {
  it('refuses a second start until the first is over', () => {
    const control = createRunControl();
    expect(control.claim()).toBe(true);
    expect(control.claim()).toBe(false);
    control.release();
    expect(control.claim()).toBe(true);
  });

  it('aborts the running import when the provider unmounts', () => {
    const control = createRunControl();
    const unmount = control.mount();
    const signal = control.lifetime();
    const cancel = control.newCancel();
    unmount();
    expect(signal.aborted).toBe(true);
    expect(cancel.signal.aborted).toBe(true);
  });

  it('lives again after a second mount', () => {
    const control = createRunControl();
    control.mount()();
    control.mount();
    expect(control.lifetime().aborted).toBe(false);
    expect(control.newCancel().signal.aborted).toBe(false);
  });

  it('cancels one import without ending the app', () => {
    const control = createRunControl();
    control.newCancel().abort();
    expect(control.lifetime().aborted).toBe(false);
  });
});

describe('watchRuns', () => {
  function fakeEnv() {
    let tick: (() => void) | null = null;
    const env: WatchEnv & { shown: boolean } = {
      shown: true,
      visible: () => env.shown,
      every: vi.fn((_ms, run) => {
        tick = run;
        return () => {
          tick = null;
        };
      }),
    };
    return { env, tick: () => tick?.() };
  }

  it('asks every few seconds while a run goes, and stops', () => {
    const { env, tick } = fakeEnv();
    const refresh = vi.fn();
    const stop = watchRuns(true, refresh, env);
    expect(env.every).toHaveBeenCalledWith(WATCH_INTERVAL_MS, expect.any(Function));
    tick();
    env.shown = false;
    tick();
    expect(refresh).toHaveBeenCalledTimes(1);
    env.shown = true;
    stop();
    tick();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('sets no timer with nothing running', () => {
    const { env } = fakeEnv();
    watchRuns(false, vi.fn(), env);
    expect(env.every).not.toHaveBeenCalled();
  });

  it('never asks faster than every 2 seconds', () => {
    expect(WATCH_INTERVAL_MS).toBeGreaterThanOrEqual(2000);
  });
});
