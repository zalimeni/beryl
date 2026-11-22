import { expect, mainNav, requireWrites, signIn, test } from './helpers';

// The journeys sign in as the test people from supabase/seed.sql and write to
// the database the site points at. Run them only against a preview branch or
// a local stack.

test.describe('journeys', () => {
  requireWrites();

  test('the editor signs in and sees the app', async ({ page }) => {
    await signIn(page, 'editor');
    await expect(mainNav(page)).toHaveText(['Plan', 'Recipes', 'Groceries', 'Import', 'More']);
  });

  test('the editor adds a recipe by hand', async ({ page }) => {
    const title = `E2E soup ${Date.now()}`;
    await signIn(page, 'editor');
    await page.goto('/recipes/new');
    await page.getByLabel('Title', { exact: true }).fill(title);
    await page.getByLabel('Servings', { exact: true }).fill('4');
    await page
      .getByLabel('Ingredients', { exact: true })
      .fill('2 tbsp olive oil\n1 onion, chopped');
    await page
      .getByLabel('Steps', { exact: true })
      .fill('Soften the onion.\nAdd the rest and simmer.');
    await page.getByRole('button', { name: 'Save recipe' }).click();

    await expect(page).toHaveURL(/\/recipes\/[0-9a-f-]{36}/);
    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
    await expect(page.getByText('2 tbsp olive oil')).toBeVisible();
  });

  test('the editor plans a meal and marks it cooked', async ({ page }) => {
    await signIn(page, 'editor');
    await page.goto('/plan');
    const today = page
      .locator('li.plan-day')
      .filter({ has: page.getByText('Today', { exact: true }) });
    await today.getByRole('link', { name: /Add a meal/ }).click();
    // A recipe can be in both the suggestions and the list, so take the first.
    await page.getByRole('button', { name: 'Add Test bean salad' }).first().click();

    await expect(page).toHaveURL(/\/plan\?week=/);
    const meal = today.locator('li.plan-meal').filter({ hasText: 'Test bean salad' }).last();
    await expect(meal).toBeVisible();
    await meal.getByRole('button', { name: 'Cooked Test bean salad' }).click();
    await expect(meal.getByText('Cooked', { exact: true })).toBeVisible();
    await expect(meal.getByRole('button', { name: 'Undo cooked Test bean salad' })).toBeVisible();

    // Tidy up, so a rerun on the same database starts clean.
    await meal.getByRole('button', { name: 'Undo cooked Test bean salad' }).click();
    await meal.getByRole('button', { name: 'Remove Test bean salad' }).click();
    await expect(meal).toHaveCount(0);
  });

  test('an editor may open Devices and pick what a token is for', async ({ page }) => {
    await signIn(page, 'editor');
    await page.goto('/settings');
    await page.getByRole('link', { name: /Devices/ }).click();
    await expect(page).toHaveURL(/\/settings\/devices/);
    const purpose = page.getByLabel('Used for');
    await expect(purpose.locator('option')).toHaveText(['Grocery sync', 'Send to Beryl']);
    await expect(purpose).toHaveValue('sync');
  });

  test('a recipe draft stays on the device after signing out', async ({ page }) => {
    await signIn(page, 'editor');
    await page.goto('/recipes/new');
    await page.getByLabel('Title', { exact: true }).fill('E2E unsaved draft');
    // The draft is written after a short pause in typing.
    await expect
      .poll(() => page.evaluate(() => window.localStorage.getItem('beryl:recipe-draft:new')))
      .not.toBeNull();

    await page.goto('/settings');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/sign-in/);

    await signIn(page, 'editor');
    await page.goto('/recipes/new');
    await expect(page.getByText('You have unsaved changes from earlier.')).toBeVisible();

    // Tidy up, so a rerun starts clean.
    await page.evaluate(() => window.localStorage.removeItem('beryl:recipe-draft:new'));
  });
});
