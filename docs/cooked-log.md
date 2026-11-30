# Cooked log

This page explains the cooked log: how a meal is marked cooked, how the week compares plan and actual, and how the data is stored.

Issues: #24, #307, #446. The code is in `apps/web/lib/cooked/`, `apps/web/app/(app)/plan/`, the recipe page (`apps/web/app/(app)/recipes/[id]/`), and `packages/core/src/plan/cooked.ts`. The table and view are in `supabase/migrations/20261118140000_cooked_log.sql`.

## Who can use it

Admins and editors can see and change the log. Non-members cannot. Row-level security enforces this, as for `plan_entries`. Every server action also calls `requireRole`.

## Rules

- Nothing is marked cooked automatically. Rows are written only when a person taps a button.
- A meal is a main with its sides and dessert (see [plan.md](plan.md)). Marking the main cooked writes one row for the main and one for each extra, in one insert, so all are cooked or none are. An extra that is already cooked is skipped. The extras have no Cooked button of their own, and a cooked meal takes no more extras.
- Undo on the main deletes the main's row and its extras' rows in one statement.
- A cooked meal cannot be removed from the plan. Undo cooked first.
- A planned recipe is cooked at most once (`cooked_meals_plan_entry_id_key`).
- A planned meal marked cooked on or after its day is recorded on its planned day. One marked before its day was cooked early, so it is recorded today (`cookedOnFor`).
- An unplanned meal can be logged for today or an earlier day, not a later one (`canLogCookedOn`).
- "Today" is the household date from `household_today()`.

## Where it shows

| Place                      | What it does                                                                                                                                                                                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/plan`, each planned meal | "Cooked" marks the meal and its extras. A cooked meal shows a Cooked label (its extras too) and "Undo cooked", which undoes the whole meal. A past meal that was not cooked stays on the day with a Not cooked label. Swap is hidden once a meal is cooked.   |
| `/plan`, each day          | Unplanned meals cooked that day, with Cooked and Not planned labels and an undo. "Log a cooked meal" (today and earlier) opens the picker at `/plan/add?on=YYYY-MM-DD&log=1`.                                                                                 |
| `/plan`, today's card      | A "Yesterday: <recipe>" row for a meal planned yesterday that was not marked (#446), with Cooked and Didn't. Cooked writes the same rows as the card button, dated yesterday. Didn't writes nothing and hides the row on that device. See [plan.md](plan.md). |
| `/plan`, above the days    | One line of plan versus actual, such as "Cooked 2 of 4 planned meals. 1 not cooked. 1 unplanned meal cooked." (`planVersusActual`).                                                                                                                           |
| `/recipes/<id>`            | "Last cooked" with the date and the count, or "Not yet". "Cooked today" logs one meal. When the recipe is planned today and not cooked, it marks that planned meal instead, and its extras with it when it is a main.                                         |

Past weeks are the history: Previous week shows what was planned and what was eaten.

## Data

`cooked_meals` holds one row per recipe cooked. A cooked meal with two sides is three rows.

| Column          | Notes                                                                                                                        |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `cooked_on`     | The household calendar date. Defaults to `household_today()`. 2000-01-01 to 2199-12-31.                                      |
| `recipe_id`     | Required. Deleting the recipe deletes its cooked rows (`on delete cascade`).                                                 |
| `plan_entry_id` | The planned meal, or null for an unplanned meal. Removing the planned meal sets it to null, so the meal counts as unplanned. |

- Only `cooked_on`, `recipe_id`, and `plan_entry_id` are writable, on insert. There is no update: undo deletes the row (for a main, with its extras' rows).
- Why cascade on recipe delete: a cooked row must name a recipe to mean anything. Recipes are retired, not deleted, in normal use, and retiring keeps the history. Deleting is a deliberate purge.
- For a planned recipe, the server takes the recipe from the plan entry. The database does not check that the two match.

`recipe_cook_stats` is a view with one row per cooked recipe: `recipe_id`, `cook_count`, and `last_cooked_on`. It is `security_invoker`, so it shows rows only to admins and editors. Ranking by recency (#25) reads it.

## Not done yet

- A history page that lists meals across weeks. The week view covers it for now.
- A cook count on the recipe list, and sorting by last cooked.
- Changing the date of a cooked meal. Undo and log it again.
