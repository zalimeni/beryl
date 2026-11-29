# Reset household data

An admin can wipe the household's data for a clean start, for example while testing real imports. The button is "Reset data", in the danger section at the bottom of Settings, Household. Editors do not see it, and the database refuses them if they call it.

## How it works

1. The admin presses "Reset data". A dialog lists what will be deleted, with live counts, and what will stay.
2. The red "Reset data" button in the dialog stays disabled until the admin types `RESET` (capitals, nothing else). The server action checks the word again.
3. The server action calls `reset_household_data()`. It runs in one transaction. If it fails, nothing is deleted.
4. Only after that succeeds, the action deletes the picture files through the Storage API, as the signed-in admin. The `recipe-images` delete policy allows admin and editor members, so no policy change was needed. If a file cannot be removed, the reset still stands. The file stays private and the page says so.

## The function

`public.reset_household_data(p_reset_catalog boolean default false)` is `security definer` with `search_path = ''`. It checks first that `current_member_role()` is `admin`, and raises `42501` otherwise. Execute is revoked from `public`, `anon`, and `service_role`, and granted to `authenticated` only. It first takes the same two advisory locks as `grocery_sync_push_v2()` and `grocery_queue_send()`, in the same order, so a sync push or a send in flight finishes before the reset starts. A recipe saved at the same moment takes no lock, so it may survive the reset. It never touches `auth.users` or Storage. It deletes in a fixed order, children before parents, and returns the number of rows deleted for each kind.

Every delete is `where true`, because there is one household today. Before multi-tenancy (#283), scope each delete by household.

The migration is `supabase/migrations/20261126060000_reset_household_data.sql`. `20261126070000_import_runs.sql` added the import log to it, and `20261126140000_recipe_sources.sql` added one more delete, of `recipe_sources`, before the recipes. The result keys did not change until `20261129103245_remove_grocery_sync_v1.sql` dropped the list mirror table and its key, `grocery_mirror_items`. Tests are in `packages/db/src/reset-household-data.test.ts`.

## What is deleted and what is kept

| Table                                                         | Result                             | Why                                                                                                                                                                                                       |
| ------------------------------------------------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `recipes`                                                     | Deleted                            | The point of the reset.                                                                                                                                                                                   |
| `recipe_ingredients`                                          | Deleted                            | Ingredient lines belong to recipes.                                                                                                                                                                       |
| `recipe_sources`                                              | Deleted                            | The source data of imported recipes (#326). It goes with the recipes.                                                                                                                                     |
| `plan_entries`                                                | Deleted                            | Plan rows, including notes and extras.                                                                                                                                                                    |
| `cooked_meals`                                                | Deleted                            | The cooked log.                                                                                                                                                                                           |
| `attention_items`                                             | Deleted                            | To fix items. Failed imports are items of kind `import_failed`.                                                                                                                                           |
| `import_runs`, `import_run_recipes`, `import_run_ingredients` | Deleted                            | The import log (#378). It describes recipes that the reset deletes. The catalog entries it recorded stay, as the catalog does.                                                                            |
| `pantry_checks`                                               | Deleted                            | The stock answers of the grocery review (#376). They describe the larder, not the catalog. The answers carry no count in the result.                                                                      |
| `parse_corrections`                                           | Deleted                            | Corrections point at lines that no longer exist.                                                                                                                                                          |
| `grocery_queue`, `grocery_queue_recipes`                      | Deleted                            | Grocery lines and their recipe links.                                                                                                                                                                     |
| `grocery_purchases`                                           | Deleted                            | Purchase history.                                                                                                                                                                                         |
| Files in the `recipe-images` bucket                           | Deleted                            | Removed through the Storage API after the database step.                                                                                                                                                  |
| `members`                                                     | Kept                               | People and roles. The last admin must stay.                                                                                                                                                               |
| `grocery_devices`                                             | Kept                               | Device tokens. Deleting them would break the phones' sync and the share Shortcut.                                                                                                                         |
| `recipes_rate_limits`                                         | Kept                               | A per-device counter, not household data.                                                                                                                                                                 |
| `household_settings`, `preferences`, `preference_notes`       | Kept                               | How the household cooks. These are data, and a reset is not a change of tastes.                                                                                                                           |
| `canonical_ingredients`, `ingredient_aliases`                 | Kept, or reset to the starter list | The ingredient catalog, including what the household added. See [Resetting the catalog](#resetting-the-catalog). Each ingredient's `stock_lasts` (#461) is set back to `normal`, as it is household data. |
| `feedback`                                                    | Kept                               | Notes about the app, not household data (#339). The owner triages them separately.                                                                                                                        |
| `starter_catalog`, `starter_aliases`                          | Kept                               | Read-only reference data for the catalog reset (#397).                                                                                                                                                    |
| `auth.users`                                                  | Kept                               | Never touched.                                                                                                                                                                                            |

## Before you reset

- Your Reminders list is not changed. Lines already on the phone stay there. Beryl no longer knows about them.
- Deleting `parse_corrections` loses corrections that have not been exported. Run the corrections export first if you want them as fixtures.

## Resetting the catalog

Issue: #397. The dialog has an unticked box, "Also reset the ingredient catalog to the starter list". Only an admin sees it. It goes to the same function in the same transaction, as `reset_household_data(p_reset_catalog => true)`. The migration is `supabase/migrations/20261129202000_starter_catalog.sql`, and its tests are in `packages/db/src/starter-catalog-reset.test.ts`.

The signature changed from `reset_household_data()` to `reset_household_data(boolean default false)`. The migration drops the old function and makes the new one, with the same body, `security definer`, empty `search_path`, admin check, locks, and grants (execute for `authenticated` only). A call with no argument works as before. The result has two more keys, `catalog_removed` and `catalog_restored`, only when the box is ticked.

### Where the starter list lives

Two read-only tables, `starter_catalog` (name, food group, shelf life, weights, buy-as kind) and `starter_aliases` (alias, ingredient name). The migration fills them with plain `insert` statements. It is written by `pnpm --filter @beryl/core catalog:starter-tables` from the frozen catalog migrations (the starter list, its growth, the buy-as kinds, and the orange pepper aliases), merged as Postgres merged them. The generated text is committed, and `starter-tables-sql.test.ts` fails when the file and the generator differ. A db test compares the tables with the catalog of a fresh database, aliases included, so the two cannot drift.

Why tables and not a server action with batches: a table is one source that the function reads inside its own transaction, with no data from the browser, and nothing to keep in step. RLS is on and no policy or table right is granted, so no API role can read or write them (rules 5 and 6; there is no key, as `name` and `alias` are the natural keys of a fixed list). Only the owner reads them, through the definer function. A later migration that grows the catalog must add its rows to these tables as well, or the db test fails.

### What the option does

After the household data is gone, in the same transaction:

1. An ingredient that is not on the starter list is deleted, with its aliases, **unless a preference points at it**. Deleting that one would unlink a standing rule (and break the rule that a preference with a type needs an ingredient), so it stays, with its own aliases. Every other table that points at an ingredient was emptied above.
2. A starter ingredient keeps only its starter aliases. An alias of a kept ingredient is removed when it is also a starter alias or a starter name. The starter list wins.
3. Missing starter ingredients are added. The ones that exist get the starter food group, shelf life, weights, and buy-as kind back, so an edit or a picked buy-as kind is undone. `nutrient_ref` is left as it is. Missing starter aliases are added, unless the alias is already an ingredient name.
4. After it, the catalog equals the starter list, plus any ingredient a preference kept.

The dialog says this in plain words, and the "will stay" list reads "The ingredient catalog, unless you tick the box below". Without the box, nothing about the catalog changes except `stock_lasts`, as before.
