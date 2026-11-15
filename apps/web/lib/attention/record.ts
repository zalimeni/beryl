import 'server-only';
import { createRecipesClient } from '../recipes/db';
import { validateAttentionInput, type AttentionInput } from './validate';

export type RecordResult =
  { readonly ok: true; readonly id: string } | { readonly ok: false; readonly message: string };

/**
 * Add an item to the needs-attention list. Other features call this when
 * something did not work: an import that failed, a capture that is missing a
 * piece, a grocery item that could not be matched.
 *
 * It acts as the signed-in user, so row-level security applies and only an
 * admin or editor can add an item. Text is trimmed and shortened, never
 * refused for length. It never throws: a caller is usually already handling
 * a problem, so a second failure comes back as `{ ok: false, message }`.
 * The caller should still show its own error. Do not rely on this alone.
 *
 * Do not put secrets or tokens in `detail`. It is shown to every admin and
 * editor.
 */
export async function recordAttentionItem(input: AttentionInput): Promise<RecordResult> {
  const checked = validateAttentionInput(input);
  if (!checked.ok) return checked;

  try {
    const supabase = await createRecipesClient();
    const { data, error } = await supabase
      .from('attention_items')
      .insert(checked.value)
      .select('id')
      .single<{ id: string }>();
    if (error) {
      console.error('record attention item failed', { code: error.code });
      return { ok: false, message: 'Could not add the item to the needs-attention list.' };
    }
    return { ok: true, id: data.id };
  } catch (error) {
    console.error('record attention item failed', {
      name: error instanceof Error ? error.name : 'unknown',
    });
    return { ok: false, message: 'Could not add the item to the needs-attention list.' };
  }
}
