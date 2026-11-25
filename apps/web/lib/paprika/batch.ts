// Group recipes into batches for the server. Pure.

import type { PaprikaFields } from '@beryl/core';
import { BATCH_CHARS, BATCH_RECIPES } from './limits';
import type { ReadFailure } from './messages';

/** One recipe in a batch: its fields, or why it could not be read. */
export type BatchItem =
  | { position: number; fields: PaprikaFields; replaceEdited?: boolean }
  | { position: number; readError: ReadFailure };

/** The size of an item as JSON text, in characters. */
export function itemChars(item: BatchItem): number {
  return JSON.stringify(item).length;
}

/**
 * Collects items and says when a batch is ready. A batch ends at
 * `maxItems`, or before an item that would take it over `maxChars`. An item
 * that is big on its own goes alone.
 */
export class Batcher {
  private items: BatchItem[] = [];
  private chars = 0;

  constructor(
    private readonly maxItems: number = BATCH_RECIPES,
    private readonly maxChars: number = BATCH_CHARS,
  ) {}

  /** Add an item. Returns the batches that are ready to send, in order. */
  add(item: BatchItem): BatchItem[][] {
    const size = itemChars(item);
    const ready: BatchItem[][] = [];
    if (this.items.length > 0 && this.chars + size > this.maxChars) ready.push(this.take());
    this.items.push(item);
    this.chars += size;
    if (this.items.length >= this.maxItems) ready.push(this.take());
    return ready;
  }

  /** The items waiting, or null when there are none. */
  flush(): BatchItem[] | null {
    return this.items.length > 0 ? this.take() : null;
  }

  private take(): BatchItem[] {
    const batch = this.items;
    this.items = [];
    this.chars = 0;
    return batch;
  }
}
