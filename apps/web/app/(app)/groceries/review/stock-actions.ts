'use server';

import { requireRole } from '../../../../lib/auth/session';
import { recordStockAnswer } from '../../../../lib/groceries/review-stock';
import { parseStockAnswer } from '../../../../lib/groceries/review-stock-input';
import { TAB_ROLES } from '../../../../lib/nav/tabs';

export type StockResult = { status: 'ok' } | { status: 'error'; message: string };

/**
 * "Have it" or "Need it" for one ingredient in the review (#376). The
 * database stamps the answer with the time and the member. Admins and
 * editors only: row-level security refuses anyone else, and the error is
 * said plainly.
 */
export async function saveStockAnswer(raw: unknown): Promise<StockResult> {
  await requireRole(TAB_ROLES.groceries);
  const parsed = parseStockAnswer(raw);
  if (!parsed.ok) return { status: 'error', message: parsed.message };
  try {
    await recordStockAnswer(parsed.value.canonicalIngredientId, parsed.value.have);
  } catch (error) {
    const code = (error as { cause?: { code?: string } }).cause?.code;
    console.error('groceries: save stock answer failed', { code });
    return {
      status: 'error',
      message:
        code === '42501'
          ? 'You do not have permission to do that.'
          : 'The answer was not saved. Try again.',
    };
  }
  return { status: 'ok' };
}
