import { expect, test as base, type Page } from '@playwright/test';
import { PEOPLE, type Person } from './people';

/**
 * Journeys that sign in or write run only when E2E_ALLOW_WRITES is "true".
 * Set it only for a preview or a local stack, never for production.
 */
export const writesAllowed = process.env.E2E_ALLOW_WRITES === 'true';

export const test = base;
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
