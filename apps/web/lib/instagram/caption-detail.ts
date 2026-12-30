// The caption kept on a failed post's To fix item (`detail.caption`). Pure.
//
// The caption is untrusted text written by a stranger. It is stored so a
// person can read why the post failed. It is only ever shown as plain text:
// React escapes it, it is never a link, and it is never put through a
// Markdown or HTML reader. Hidden and control characters are removed here so
// the text a person sees is the text anyone else reads.

import { captionForDetail } from '@beryl/core';

export { CAPTION_DETAIL_MAX, captionForDetail } from '@beryl/core';

/**
 * Split an item's `detail` into its caption and the other keys. The caption
 * is shown on its own, as a plain block. Anything but a non-empty string
 * under `caption` is left in the rest.
 */
export function splitCaption(detail: unknown): { caption: string | null; rest: unknown } {
  if (typeof detail !== 'object' || detail === null || Array.isArray(detail)) {
    return { caption: null, rest: detail };
  }
  const { caption, ...rest } = detail as Record<string, unknown>;
  if (typeof caption !== 'string' || caption.trim() === '') return { caption: null, rest: detail };
  return { caption: captionForDetail(caption), rest };
}
