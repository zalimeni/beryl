import { assertEquals } from 'jsr:@std/assert@1';
import { createUsageRecorder, TOUCH_EVERY_MS } from './usage.ts';

function setup(fail = false) {
  let now = 1_000_000;
  const calls: string[] = [];
  const logs: Record<string, unknown>[] = [];
  const record = createUsageRecorder({
    touch: (token) => {
      calls.push(token);
      return fail
        ? Promise.reject(Object.assign(new Error('secret detail'), { status: 500, code: 'XX000' }))
        : Promise.resolve();
    },
    nowMs: () => now,
    logError: (_event, fields) => logs.push(fields),
  });
  return {
    record,
    calls,
    logs,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

Deno.test('calls the database once per person per window', async () => {
  const t = setup();
  await t.record('tok-a', 'user-a');
  await t.record('tok-a', 'user-a');
  await t.record('tok-b', 'user-b');
  assertEquals(t.calls, ['tok-a', 'tok-b']);
  t.advance(TOUCH_EVERY_MS);
  await t.record('tok-a2', 'user-a');
  assertEquals(t.calls, ['tok-a', 'tok-b', 'tok-a2']);
});

Deno.test('a failure does not throw, logs only a status and code, and retries soon', async () => {
  const t = setup(true);
  await t.record('tok', 'user');
  assertEquals(t.logs, [{ status: 500, code: 'XX000' }]);
  await t.record('tok', 'user');
  assertEquals(t.calls.length, 1);
  t.advance(60_000);
  await t.record('tok', 'user');
  assertEquals(t.calls.length, 2);
});
