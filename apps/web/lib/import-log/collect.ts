// Collect the recipe ids that an import saved, so the server action can log
// them. It wraps the importer's `save` and `replace` and changes nothing
// about what they return. A replace that wrote nothing (`unchanged`) is not
// collected: no recipe changed, so the log has nothing to say. Pure.

interface Saved {
  ok: boolean;
  value?: string;
  unchanged?: boolean;
}

export interface Collected {
  created: string[];
  replaced: string[];
}

export function collectSaves<A extends unknown[], S extends Saved, R extends Saved>(
  save: (...args: A) => Promise<S>,
  replace: (id: string, ...args: A) => Promise<R>,
): {
  collected: Collected;
  save: (...args: A) => Promise<S>;
  replace: (id: string, ...args: A) => Promise<R>;
} {
  const collected: Collected = { created: [], replaced: [] };
  return {
    collected,
    save: async (...args) => {
      const result = await save(...args);
      if (result.ok && typeof result.value === 'string') collected.created.push(result.value);
      return result;
    },
    replace: async (id, ...args) => {
      const result = await replace(id, ...args);
      if (result.ok && result.unchanged !== true) collected.replaced.push(id);
      return result;
    },
  };
}
