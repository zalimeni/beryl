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
