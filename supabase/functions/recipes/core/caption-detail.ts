// GENERATED from packages/core/src/recipe-import/caption-detail.ts. Do not edit.
// Run `pnpm --filter @beryl/core vendor:functions` after changing the source.

// The caption kept on a failed post's To fix item (`detail.caption`). Pure.
// Used by the Instagram import and by the share path.
//
// The caption is untrusted text written by a stranger. It is stored so a
// person can read why the post failed, and only ever shown as plain text.
// Hidden and control characters are removed here so the text a person sees is
// the text anyone else reads. `recipes_record_failure` removes the same
// characters again.

/** Characters of caption kept on an item, at most. */
export const CAPTION_DETAIL_MAX = 5000;

// Control characters except tab and line feed, zero-width and invisible marks
// (U+200B-200F, U+2060-2064, U+FEFF), the Arabic letter mark (U+061C), line
// and paragraph separators, and direction overrides, the noncharacters U+FFFE and U+FFFF, and the
// Unicode tag characters (U+E0000-E007F).
/* eslint-disable no-control-regex */
const HIDDEN =
  /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\ufeff\ufffe\uffff\u{e0000}-\u{e007f}]/gu;
/* eslint-enable no-control-regex */

/** The caption as stored: no hidden characters, at most `CAPTION_DETAIL_MAX` characters. */
export function captionForDetail(caption: string): string {
  const clean = caption.replace(/\r\n?/g, '\n').replace(HIDDEN, '').trim();
  if (clean.length <= CAPTION_DETAIL_MAX) return clean;
  let end = CAPTION_DETAIL_MAX;
  const last = clean.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return clean.slice(0, end).trimEnd();
}
