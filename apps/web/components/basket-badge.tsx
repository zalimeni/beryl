import { countPhrase } from '../lib/attention/plural';
import { countBasket } from '../lib/groceries/basket';

/**
 * The count of recipes in the grocery basket (#390), on the Groceries tab. A
 * server component that waits for its query, so the navigation puts it
 * behind `Suspense` and the page never waits for it. It shows nothing at
 * zero, and nothing if the query fails (logged by code only).
 */
export async function BasketBadge() {
  let count = 0;
  try {
    count = await countBasket();
  } catch (error) {
    console.error('nav: count basket failed', {
      code: (error as { cause?: { code?: string } }).cause?.code,
    });
  }
  if (count <= 0) return null;
  return (
    <span className="nav-badge">
      {/* The number is for eyes. The hidden words carry it for everyone else. */}
      <span aria-hidden="true">{count}</span>
      <span className="visually-hidden">, {countPhrase(count, 'recipe')} in the basket</span>
    </span>
  );
}
