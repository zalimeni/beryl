import { expect, test as base, type Page } from '@playwright/test';
import { bypassHeadersFor } from './bypass';
import { PEOPLE, type Person } from './people';

/**
 * Journeys that sign in or write run only when E2E_ALLOW_WRITES is "true".
 * Set it only for a preview or a local stack, never for production.
 */
export const writesAllowed = process.env.E2E_ALLOW_WRITES === 'true';

/**
 * Every spec imports `test` from here (ESLint enforces it for *.e2e.ts). It
 * adds the Vercel bypass headers only to requests for the base URL origin,
 * never to other origins such as Supabase (#480).
 *
 * Until the bypass cookie is set, a same-origin request that redirects to
 * another origin re-sends the header. Journeys must not follow external
 * redirects. Once the context holds the `_vercel_jwt` cookie for the base
 * URL, the headers are no longer added.
 */
export const test = base.extend({
  context: async ({ context, baseURL }, provide) => {
    const secret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
    if (secret && baseURL) {
      let cookieSet = false;
      await context.route('**/*', async (route) => {
        const request = route.request();
        if (!cookieSet) {
          cookieSet = (await context.cookies(baseURL)).some((c) => c.name === '_vercel_jwt');
        }
        const extra = cookieSet ? {} : bypassHeadersFor(request.url(), baseURL, secret);
        if (Object.keys(extra).length === 0) return route.continue();
        return route.continue({ headers: { ...request.headers(), ...extra } });
      });
    }
    await provide(context);
  },
});
export { expect };

export function requireWrites(): void {
  test.skip(!writesAllowed, 'Set E2E_ALLOW_WRITES=true to run journeys that sign in and write.');
}

/** Sign in with email and password, and wait until the app has loaded. */
export async function signIn(page: Page, person: Person): Promise<void> {
  const { email, password } = PEOPLE[person];
  await page.goto('/sign-in');
  await page.locator('#password-email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).not.toHaveURL(/\/sign-in/);
}

/** The links in the main navigation, by name. */
export function mainNav(page: Page) {
  return page.getByRole('navigation', { name: 'Main' }).getByRole('link');
}
