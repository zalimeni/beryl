// Check what an importer hands over as source data. Pure.

import { capMarkdown, READER_VIEW_MAX_CHARS } from '@beryl/core';
import { isWebAddress } from '../recipes/format';
import type { SourceInput } from './kinds';

const MAX_URL_CHARS = 2000;

/** The input as the database takes it, or null when there is nothing to keep. Pure. */
export function checkedSource(input: SourceInput): SourceInput | null {
  const content = input.content.trim();
  if (content === '') return null;
  const url =
    input.url !== null && input.url.length <= MAX_URL_CHARS && isWebAddress(input.url)
      ? input.url
      : null;
  return {
    kind: input.kind,
    url,
    content: capMarkdown(content, READER_VIEW_MAX_CHARS).markdown,
  };
}
