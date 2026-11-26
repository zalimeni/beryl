// What the server accepts for one batch. The browser's work is not trusted:
// every field is checked here, with a size limit, and anything unknown is
// refused. Pure.

import {
  PAPRIKA_FIELD_MAX,
  PAPRIKA_FIELD_NAMES,
  PAPRIKA_LIMITS,
  type PaprikaFields,
  type PaprikaTextFields,
} from '@beryl/core';
import { z } from 'zod';
import { SERVER_BATCH_RECIPES_MAX } from './limits';
import { READ_FAILURES, type ReadFailure } from './messages';

const fieldValue = (max: number) => z.union([z.string().max(max), z.number(), z.null()]);

const textShape = Object.fromEntries(
  PAPRIKA_FIELD_NAMES.map((name) => [name, fieldValue(PAPRIKA_FIELD_MAX[name])]),
) as Record<keyof PaprikaTextFields, ReturnType<typeof fieldValue>>;

// Categories are text only, with the limits the browser applies. They are
// cleaned into tags on the server by the core mapper.
const categories = z
  .array(z.string().max(PAPRIKA_LIMITS.rawCategory))
  .max(PAPRIKA_LIMITS.rawCategories)
  .nullable();

const fieldsShape = { ...textShape, categories };

const position = z.number().int().min(1).max(100_000);

const item = z.union([
  z.strictObject({
    position,
    fields: z.strictObject(fieldsShape),
    // The person chose to replace an edited recipe in the review step.
    replaceEdited: z.boolean().optional(),
  }),
  z.strictObject({ position, readError: z.enum(READ_FAILURES) }),
]);

const batch = z.strictObject({
  status: z.enum(['keep', 'to_try']),
  excludeFromFixtures: z.boolean(),
  // The browser's id for this run, so the batches of one import share a log entry.
  runId: z.string().uuid().optional(),
  items: z.array(item).min(1).max(SERVER_BATCH_RECIPES_MAX),
});

export type ServerItem =
  | { position: number; fields: PaprikaFields; replaceEdited?: boolean }
  | { position: number; readError: ReadFailure };

export interface PaprikaBatch {
  status: 'keep' | 'to_try';
  excludeFromFixtures: boolean;
  runId?: string;
  items: ServerItem[];
}

/** Check a batch from the browser. Returns null when it is not valid. */
export function parsePaprikaBatch(input: unknown): PaprikaBatch | null {
  const result = batch.safeParse(input);
  return result.success ? (result.data as PaprikaBatch) : null;
}
