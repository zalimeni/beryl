import { listIngredientNames } from '../../../lib/attention/queries';

/**
 * The names of every canonical ingredient, for the ingredient search box of
 * the "Fix reading" form. Put it behind `Suspense` so it never holds up a page.
 * A failed query leaves the list empty: typing still works.
 */
export async function IngredientDatalist({ id }: { id: string }) {
  const names = await listIngredientNames().catch(() => [] as string[]);
  return (
    <datalist id={id}>
      {names.map((name) => (
        <option key={name} value={name} />
      ))}
    </datalist>
  );
}
