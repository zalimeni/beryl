# Reset household data

An admin can wipe the household's data for a clean start, for example while testing real imports. The button is "Reset data", in the danger section at the bottom of Settings, Household. Editors do not see it, and the database refuses them if they call it.

## How it works

1. The admin presses "Reset data". A dialog lists what will be deleted, with live counts, and what will stay.
2. The red "Reset data" button in the dialog stays disabled until the admin types `RESET` (capitals, nothing else). The server action checks the word again.
3. The server action calls `reset_household_data()`. It runs in one transaction. If it fails, nothing is deleted.
4. Only after that succeeds, the action deletes the picture files through the Storage API, as the signed-in admin. The `recipe-images` delete policy allows admin and editor members, so no policy change was needed. If a file cannot be removed, the reset still stands. The file stays private and the page says so.

## The function

`public.reset_household_data()` is `security definer` with `search_path = ''`. It checks first that `current_member_role()` is `admin`, and raises `42501` otherwise. Execute is revoked from `public`, `anon`, and `service_role`, and granted to `authenticated` only. It first takes the same two advisory locks as `grocery_sync_push_v2()` and `grocery_queue_send()`, in the same order, so a sync push or a send in flight finishes before the reset starts. A recipe saved at the same moment takes no lock, so it may survive the reset. It never touches `auth.users` or Storage. It deletes in a fixed order, children before parents, and returns the number of rows deleted for each kind.

Every delete is `where true`, because there is one household today. Before multi-tenancy (#283), scope each delete by household.

The migration is `supabase/migrations/20261126060000_reset_household_data.sql`. `20261126070000_import_runs.sql` added the import log to it, and `20261126140000_recipe_sources.sql` added one more delete, of `recipe_sources`, before the recipes. The result keys did not change until `20261129103245_remove_grocery_sync_v1.sql` dropped the list mirror table and its key, `grocery_mirror_items`. Tests are in `packages/db/src/reset-household-data.test.ts`.

## What is deleted and what is kept

| Table                                                         | Result  | Why                                                                                                                                                  |
| ------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `recipes`                                                     | Deleted | The point of the reset.                                                                                                                              |
| `recipe_ingredients`                                          | Deleted | Ingredient lines belong to recipes.                                                                                                                  |
| `recipe_sources`                                              | Deleted | The source data of imported recipes (#326). It goes with the recipes.                                                                                |
| `plan_entries`                                                | Deleted | Plan rows, including notes and extras.                                                                                                               |
| `cooked_meals`                                                | Deleted | The cooked log.                                                                                                                                      |
| `attention_items`                                             | Deleted | To fix items. Failed imports are items of kind `import_failed`.                                                                                      |
| `import_runs`, `import_run_recipes`, `import_run_ingredients` | Deleted | The import log (#378). It describes recipes that the reset deletes. The catalog entries it recorded stay, as the catalog does.                       |
| `pantry_checks`                                               | Deleted | The stock answers of the grocery review (#376). They describe the larder, not the catalog. The answers carry no count in the result.                 |
| `parse_corrections`                                           | Deleted | Corrections point at lines that no longer exist.                                                                                                     |
| `grocery_queue`, `grocery_queue_recipes`                      | Deleted | Grocery lines and their recipe links.                                                                                                                |
| `grocery_purchases`                                           | Deleted | Purchase history.                                                                                                                                    |
| Files in the `recipe-images` bucket                           | Deleted | Removed through the Storage API after the database step.                                                                                             |
| `members`                                                     | Kept    | People and roles. The last admin must stay.                                                                                                          |
| `grocery_devices`                                             | Kept    | Device tokens. Deleting them would break the phones' sync and the share Shortcut.                                                                    |
| `recipes_rate_limits`                                         | Kept    | A per-device counter, not household data.                                                                                                            |
| `household_settings`, `preferences`, `preference_notes`       | Kept    | How the household cooks. These are data, and a reset is not a change of tastes.                                                                      |
| `canonical_ingredients`, `ingredient_aliases`                 | Kept    | The ingredient catalog, including what the household added. Each ingredient's `stock_lasts` (#461) is set back to `normal`, as it is household data. |
| `feedback`                                                    | Kept    | Notes about the app, not household data (#339). The owner triages them separately.                                                                   |
| `auth.users`                                                  | Kept    | Never touched.                                                                                                                                       |

## Before you reset

- Your Reminders list is not changed. Lines already on the phone stay there. Beryl no longer knows about them.
- Deleting `parse_corrections` loses corrections that have not been exported. Run the corrections export first if you want them as fixtures.

## Not built: resetting the catalog

The issue asked for an unticked option, "Also reset the ingredient catalog to the starter list". It is left out. The starter list is not stored in the database. It ships as three one-off migrations (`20261116170000_starter_ingredient_catalog.sql`, `20261117020000_grow_starter_catalog.sql`, `20261122013001_grocery_buy_as_starter.sql`) generated from `packages/core/src/catalog/starter-catalog.ts`. Restoring it from a function would mean copying about 500 ingredients and 1,700 aliases, plus their buy-as values, into a second place that must then stay in step. That belongs in its own issue. The catalog is kept on every reset.
