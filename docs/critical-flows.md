# Critical user flows

This page lists the flows that must work for the household. The main device is an iPhone (iPhone 16: a 393 x 852 screen in Safari). The app must also work on a desktop.

Use this page to test a change by hand or with Playwright. Before you call user-facing work done, walk each flow that the change touches on a phone-sized screen. [Product journeys](journeys.md) gives each journey step by step and says what works today.

Each flow gives the start, the steps, and the result that shows the flow is done.

## How to test on a phone-sized screen

- Use the Playwright device `iPhone 16` with the WebKit browser. It is the closest match to Safari.
- Use the local Supabase stack and the seed people in [Testing](testing.md).
- For each page, check that:
  - the main content starts on the first screen
  - nothing is wider than the screen
  - every tap target is at least 44 px (see [Design](design.md))
  - the browser console has no errors.

## F1. Sign in and stay signed in

Start: a new phone, on the sign-in page.

1. Sign in with a password, or ask for a sign-in code by email and type it.
2. The app opens the page that was asked for, or Plan.

Done: the person is signed in, and sign-out works. A person who is not a member sees the no-access page.

## F2. Add a recipe by hand

Start: Recipes, then Add recipe.

1. Type the title, ingredients, steps, servings, times, course, and tags.
2. Leave the page by mistake. Come back and restore the draft.
3. Save.

Done: the recipe page shows the lines, the steps, and the course. Only lines that are not matched are flagged.

## F3. Import recipes

Start: Import. The sources are a web link, a Paprika file, and an Instagram export.

1. Pick a source, follow the steps, and import.
2. Read the summary. Open To fix for the lines that need a check.
3. Import the same file again. Choose Keep mine for the recipes that were edited.

Done: the recipes are on the shelf, with no duplicates. The summary counts are correct. Each warning shows somewhere in the app.

## F4. Find a recipe to cook

Start: Recipes.

1. Search by title or by ingredient. Filter by course, status, or time.
2. Open a recipe. Read the ingredients and the steps on the phone.

Done: the list starts near the top of the screen. The ingredients show without a long scroll.

## F5. Cook from a recipe

Start: a recipe page, in the kitchen.

1. Pick a batch size. The ingredient amounts change to match.
2. Tick the steps. Start a step timer.
3. Mark the recipe Cooked today.

Done: the amounts are correct for the batch, and a flagged line shows that it was not scaled. The step ticks and the timer work with one hand. The cooked log shows the meal.

## F6. Fix ingredient lines

Start: Recipes, then To fix. Or start from a flagged line on a recipe page.

1. Open the Fix line sheet. Correct the line, or match a new wording.
2. Set "How you buy it" if it is needed.

Done: the flag goes away, and the marker in the recipe list goes away.

## F7. Plan the week

Start: Plan.

1. Add a meal for each day: a recipe, leftovers, a frozen meal, a day off, or a note.
2. Add a side. Set a batch size. Swap a meal. Remove a meal.
3. On the day, mark the meal cooked.

Done: today is easy to find. Leftovers and frozen meals are clearly marked. The week is easy to read in a few seconds. A swap does not leave leftovers that point to a meal that is no longer planned.

## F8. Shop for the week

Start: Plan, then Add the week to groceries. Or start from Add to groceries on a recipe.

1. On the review, answer "Have it?", fix lines, pick kinds, and do the weekly stock check.
2. Send the list, with the Shortcut or the share sheet.
3. The Groceries page shows the lines that are queued, on the list, and bought.

Done: only food that must be bought is sent. Amounts combine and scale by batch. Leftovers and frozen meals add nothing.

## F9. Run the household

Start: More.

1. Add a member. Set the household time zone and size.
2. Add a device for the Shortcut. Revoke it, then delete it.
3. Undo an import from the import log. Clean up the catalog.

Done: each admin task shows a clear result and has a way back.
