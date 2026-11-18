# Meal plan

This page explains the meal plan: the week view, how meals are added, swapped, and removed, and how the data is stored.

Issues: #23, #25. The code is in `apps/web/app/(app)/plan/`, `apps/web/lib/plan/`, and `packages/core/src/plan/`. The table is in `supabase/migrations/20261118120000_meal_plan.sql`.

## Who can use it

Admins and editors can see and change the plan. The groceries role and non-members cannot. The database enforces this with row-level security, the same as the recipe tables. See [auth.md](auth.md). The pages only decide what to show.

## Pages

| Page        | What it does                                                                                                                                                                       |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/plan`     | The week. Seven day cards, each with its meals and an "Add a meal" button. Previous week and Next week move by seven days. `?week=YYYY-MM-DD` shows the week that holds that date. |
| `/plan/add` | The recipe picker. `?on=YYYY-MM-DD` adds a meal to that day. `?on=…&swap=<entry id>` swaps one planned meal. Search narrows the list, which holds recipes that are not retired.    |

Each meal links to its recipe. "Cooked" marks it cooked; see [cooked-log.md](cooked-log.md). "Swap" opens the picker for that meal only: the day and kind stay the same, and nothing else in the plan changes. "Remove" takes the meal off with no confirmation, because putting it back is one tap and nothing else is lost.

After an add or a swap, the app goes back to the week, scrolled to the day.

## The week

A plan week starts on the household's planning day (Settings, Household). With no planning day, it runs Monday to Sunday. This is the same week the temporary notes use (`weekEndsOnFor` in `packages/core/src/preferences/note-expiry.ts`). "Today" is the household date from `household_today()`, so the week turns over at midnight in the household time zone. The date maths is pure code in `packages/core/src/plan/week.ts`.

An address with a bad date, or a date outside 2000 to 2199, shows the current week.

## Suggestions

With no search text, the picker shows a "Suggestions" section above the full list, for add, swap, and logging an unplanned meal. It holds the household's option count of recipes (3 to 5), ranked by `rankOptions` in `packages/core/src/plan/options.ts`:

1. Recipes not cooked within the recency window come first. A recipe never cooked counts as not recent, and leads.
2. Then the one cooked longest ago. Ties go to the recipe cooked fewer times, then to a shuffle seeded by the date (an FNV-1a hash with a final mix of the recipe id and the household date). The same data on the same day gives the same list, and a new day gives a different order among equals.
3. Recipes cooked within the window come last. They fill the list only when too few others exist.

The option count and recency window are on Settings, Household (see [preferences.md](preferences.md)). The cook dates come from the `recipe_cook_stats` view ([cooked-log.md](cooked-log.md)). Retired recipes are never offered, and a swap does not offer the recipe it replaces. A search hides the section. The list below it is unchanged.

## Data

`plan_entries` holds one row per planned meal.

| Column       | Notes                                                                           |
| ------------ | ------------------------------------------------------------------------------- |
| `planned_on` | The household calendar date. 2000-01-01 to 2199-12-31.                          |
| `slot`       | `plan_slot`: `weeknight_meal` (the default), `prep_session`, or `leftovers`.    |
| `recipe_id`  | The recipe. Deleting the recipe removes it from the plan (`on delete cascade`). |

- A day can hold several meals, such as a prep session and a weeknight meal.
- The same recipe cannot be in the same slot on the same day twice (`plan_entries_day_slot_recipe_key`). That index also serves the week query.
- Only `planned_on`, `slot`, and `recipe_id` are writable. The id and the timestamps are set by the database.
- Planned is not cooked. Nothing here records that a meal was eaten. That is the cooked log: see [cooked-log.md](cooked-log.md).

## Not done yet

- Linking leftovers to the prep session they come from is its own issue (split from #23 in review).
- Marking favourites automatically from cook frequency is a follow-up issue (split from #25 in review).
- Sending the week's ingredients to the grocery list is #22.
