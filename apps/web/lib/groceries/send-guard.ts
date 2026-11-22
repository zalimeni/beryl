// One send at a time for each person (#22, review note 3). Pure.
//
// A second press while a send runs would build the same lines again, and a
// measured line would merge twice. The button is disabled on the page; this
// guard is the same rule on the server, within one server instance. The
// database takes its own lock, so two sends never interleave.

export interface SendGuard {
  /** Run `task` unless one is running for `key`. `null` means it was refused. */
  run<T>(key: string, task: () => Promise<T>): Promise<T | null>;
  running(key: string): boolean;
}

export function createSendGuard(): SendGuard {
  const active = new Set<string>();
  return {
    running: (key) => active.has(key),
    async run(key, task) {
      if (active.has(key)) return null;
      active.add(key);
      try {
        return await task();
      } finally {
        active.delete(key);
      }
    },
  };
}
