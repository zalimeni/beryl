import { z } from 'zod';

/** A raw environment source, such as `process.env`. */
export type EnvSource = Readonly<Record<string, string | undefined>>;

/** Thrown when required environment variables are missing or invalid. */
export class EnvError extends Error {
  readonly variables: readonly string[];

  constructor(message: string, variables: readonly string[]) {
    super(message);
    this.name = 'EnvError';
    this.variables = variables;
  }
}

/**
 * Parse a source against a schema. On failure, throw an EnvError that names
 * each bad variable. The message never includes a value, so secrets cannot
 * leak into logs.
 */
export function parseEnv<T extends z.ZodType>(
  schema: T,
  source: EnvSource,
  scope: string,
): z.infer<T> {
  const result = schema.safeParse(source);
  if (result.success) {
    return result.data;
  }

  const problems = new Map<string, string>();
  for (const issue of result.error.issues) {
    const name = String(issue.path[0] ?? 'unknown');
    if (problems.has(name)) continue;
    const missing = issue.code === 'invalid_type' && issue.input === undefined;
    problems.set(name, missing ? 'is missing' : 'is invalid');
  }

  const lines = [...problems].map(([name, problem]) => `  - ${name} ${problem}`);
  throw new EnvError(
    [
      `Invalid ${scope} environment variables:`,
      ...lines,
      'Set them in .env.local or in the Vercel project settings. See docs/configuration.md.',
    ].join('\n'),
    [...problems.keys()],
  );
}
