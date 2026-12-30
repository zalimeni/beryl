import { describe, expect, it, vi } from 'vitest';
import { mergeRuns, runCollection, type CallResponse } from './loop';
import type { RunReport } from './run';

const report = (over: Partial<RunReport> = {}): RunReport => ({
  imported: [],
  noRecipe: [],
  noRecipeByMessage: [],
  failed: [],
  replaced: 0,
  unchanged: 0,
  kept: 0,
  asked: [],
  unread: [],
  skipped: 0,
  needCheck: 0,
  nextStart: null,
  total: 120,
  ...over,
});

const ok = (over: Partial<RunReport>): CallResponse => ({ ok: true, report: report(over) });
const post = (n: number) => ({
  url: `https://www.instagram.com/p/P${n}/`,
  id: `r${n}`,
  title: `T${n}`,
  from: 'caption' as const,
});

describe('mergeRuns', () => {
  it('adds lists and counts, and takes the later nextStart', () => {
    const merged = mergeRuns(
      report({
        imported: [post(1)],
        noRecipe: ['a'],
        noRecipeByMessage: ['a'],
        failed: [{ url: 'f1', reason: 'timeout' }],
        replaced: 1,
        unchanged: 2,
        kept: 1,
        skipped: 1,
        nextStart: 45,
      }),
      report({
        imported: [post(2)],
        noRecipe: ['b'],
        failed: [{ url: 'f2', reason: 'no-caption' }],
        replaced: 2,
        unchanged: 1,
        kept: 2,
        skipped: 3,
        nextStart: 90,
        total: 999,
      }),
    );
    expect(merged.imported.map((p) => p.id)).toEqual(['r1', 'r2']);
    expect(merged.noRecipe).toEqual(['a', 'b']);
    expect(merged.noRecipeByMessage).toEqual(['a']);
    expect(merged.failed.map((f) => f.url)).toEqual(['f1', 'f2']);
    expect([merged.replaced, merged.unchanged, merged.kept, merged.skipped]).toEqual([3, 3, 3, 4]);
    expect(merged.nextStart).toBe(90);
    expect(merged.total).toBe(120);
  });
});

describe('runCollection', () => {
  const wait = vi.fn(async () => undefined);

  it('calls again from nextStart until every post is reached, and reports progress', async () => {
    const starts: number[] = [];
    const progress: number[] = [];
    const answers = [
      ok({ imported: [post(1)], nextStart: 45 }),
      ok({ imported: [post(2)], nextStart: 90 }),
      ok({ imported: [post(3)], nextStart: null }),
    ];
    const result = await runCollection({
      first: 0,
      total: 120,
      call: async (start) => {
        starts.push(start);
        return answers[starts.length - 1]!;
      },
      wait,
      onProgress: (reached) => progress.push(reached),
    });
    expect(starts).toEqual([0, 45, 90]);
    expect(progress).toEqual([45, 90]);
    expect(result.stoppedAt).toBeNull();
    expect(result.report?.imported).toHaveLength(3);
  });

  it('starts from the first post it is given', async () => {
    const call = vi.fn(async () => ok({ nextStart: null }));
    await runCollection({ first: 30, total: 120, call, wait });
    expect(call).toHaveBeenCalledWith(30);
  });

  it.each<[string, (n: number) => Promise<CallResponse>]>([
    ['a throw', async (n) => (n === 2 ? Promise.reject(new Error('net')) : ok({ nextStart: 45 }))],
    [
      'a server error',
      async (n) => (n === 2 ? { ok: false, message: 'bad' } : ok({ nextStart: 45 })),
    ],
  ])('retries a call once after %s', async (_name, script) => {
    let n = 0;
    const starts: number[] = [];
    const result = await runCollection({
      first: 0,
      total: 120,
      call: async (start) => {
        n += 1;
        starts.push(start);
        if (n === 1) return ok({ nextStart: 45 });
        if (n === 2) return script(2);
        return ok({ nextStart: null });
      },
      wait,
    });
    expect(starts).toEqual([0, 45, 45]);
    expect(result.stoppedAt).toBeNull();
  });

  it('keeps what it has and says where to start when the retry fails too', async () => {
    let n = 0;
    const result = await runCollection({
      first: 0,
      total: 120,
      call: async () => {
        n += 1;
        if (n === 1) return ok({ imported: [post(1)], nextStart: 45 });
        throw new Error('net');
      },
      wait,
    });
    expect(n).toBe(3);
    expect(result.stoppedAt).toBe(45);
    expect(result.report?.imported).toHaveLength(1);
  });

  it('gives a null report when the first call fails twice', async () => {
    const result = await runCollection({
      first: 10,
      total: 120,
      call: async () => ({ ok: false, message: 'Those post links were not valid.' }),
      wait,
    });
    expect(result).toEqual({
      report: null,
      stoppedAt: 10,
      message: 'Those post links were not valid.',
    });
  });

  it('stops when a call reaches nothing new', async () => {
    const call = vi.fn(async () => ok({ nextStart: 0 }));
    const result = await runCollection({ first: 0, total: 120, call, wait });
    expect(call).toHaveBeenCalledTimes(1);
    expect(result.stoppedAt).toBe(0);
  });
});

describe('a busy run', () => {
  it('waits for the earlier call, and does not count it as a failure', async () => {
    const answers: CallResponse[] = [
      { ok: false, message: 'busy', busy: true },
      { ok: false, message: 'busy', busy: true },
      { ok: false, message: 'busy', busy: true },
      ok({}),
    ];
    const onWait = vi.fn();
    const result = await runCollection({
      first: 0,
      total: 120,
      call: async () => answers.shift()!,
      wait: async () => undefined,
      onWait,
    });
    expect(result.stoppedAt).toBeNull();
    expect(onWait).toHaveBeenCalledTimes(3);
  });

  it('obeys the same rule on the retry after a failure', async () => {
    const answers: (CallResponse | Error)[] = [
      new Error('connection lost'),
      { ok: false, message: 'busy', busy: true },
      ok({}),
    ];
    const starts: number[] = [];
    const result = await runCollection({
      first: 0,
      total: 120,
      call: async (start) => {
        starts.push(start);
        const next = answers.shift()!;
        if (next instanceof Error) throw next;
        return next;
      },
      wait: async () => undefined,
    });
    expect(result.stoppedAt).toBeNull();
    expect(starts).toEqual([0, 0, 0]);
  });
});

describe('leaving the app', () => {
  it.each<[string, CallResponse]>([
    ['while waiting on a busy run', { ok: false, message: 'busy', busy: true }],
    ['before the retry', { ok: false, message: 'no' }],
  ])('sends nothing more %s', async (_name, answer) => {
    const controller = new AbortController();
    const call = vi.fn(async () => answer);
    await runCollection({
      first: 0,
      total: 120,
      call,
      wait: async () => controller.abort(),
      signal: controller.signal,
    });
    expect(call).toHaveBeenCalledTimes(1);
  });
});
