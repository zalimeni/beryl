import type { Request } from '@playwright/test';
import { expect, test } from './helpers';

// Read-only. It signs in as no one and writes nothing, so it is safe against
// any deployment.
test('the sign-in page renders @smoke', async ({ page }) => {
  await page.goto('/sign-in');
  await expect(page.getByRole('heading', { name: 'Sign in', level: 1 })).toBeVisible();
  await expect(page.locator('#password-email')).toBeVisible();
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
});

test('a signed-out visit to a page goes to sign-in @smoke', async ({ page }) => {
  await page.goto('/plan');
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fplan/);
});

// Booleans only: never print header objects, they would hold the secret.
// The CSP lets pages request only their own origin, data:, and Supabase
// images, so this asserts on whatever cross-origin requests happen to occur.
test('the bypass header goes to the base origin only @smoke', async ({
  page,
  context,
  baseURL,
}) => {
  const secret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  const requests: Request[] = [];
  context.on('request', (r) => requests.push(r));
  await page.goto('/sign-in');
  await expect(page.getByRole('heading', { name: 'Sign in', level: 1 })).toBeVisible();

  const origin = new URL(baseURL ?? 'http://localhost:3000').origin;
  const sent = async (r: Request) => 'x-vercel-protection-bypass' in (await r.allHeaders());
  const other = requests.filter(
    (r) => /^https?:/.test(r.url()) && new URL(r.url()).origin !== origin,
  );
  const otherSent = await Promise.all(other.map(sent));
  expect(otherSent.some(Boolean)).toBe(false);

  if (secret) {
    const doc = requests.find((r) => r.isNavigationRequest() && new URL(r.url()).origin === origin);
    const cookieSet = (await context.cookies(origin)).some((c) => c.name === '_vercel_jwt');
    expect((doc !== undefined && (await sent(doc))) || cookieSet).toBe(true);
  }
});
