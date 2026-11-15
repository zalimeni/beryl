import { redirect } from 'next/navigation';
import { recipesImportTarget } from '../../../../lib/nav/redirects';

// Importing a recipe from a link now lives on the Import tab. Old links and
// Shortcuts that use this address land there, with any `url` value kept.
export default async function ImportRecipeRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  redirect(recipesImportTarget(await searchParams));
}
