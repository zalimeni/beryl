# Ingredient catalog

The catalog is the list of canonical ingredients (`canonical_ingredients`) and their other names (`ingredient_aliases`). Each ingredient also carries a buy-as kind for groceries (see [Buy-as kinds](#buy-as-kinds)). A recipe line whose item matches no name or alias is flagged `unmatched-item` and shows in To fix. See [Ingredient parsing](ingredient-parsing.md#matching-and-rows) for how matching works.

## The starter catalog

A new database gets a generic starter catalog from the migration `supabase/migrations/20261116170000_starter_ingredient_catalog.sql`. It holds 494 common ingredients and 1,671 aliases. Nothing in it is specific to any household. The Supabase GitHub integration applies migrations on merge, so a hosted database gets it with no manual step. `supabase/seed.sql` used to hold a 27-item catalog that production never received; every row it held, with its weights, is in the migration, and the seed is now a comment.

The list lives in `packages/core/src/catalog/starter-catalog.ts`, one ingredient per line, grouped by food group. `pnpm --filter @beryl/core catalog:sql` writes the migration from it, and `starter-catalog-sql.test.ts` fails when the two differ.

### Rules the list follows

- Names and aliases are lowercase. Names are singular.
- The matcher turns plain plurals into singulars, so an alias lists a plural only where that rule gets it wrong (`chillies`, `kiwis`) or does not apply (`oats`, `chives`, `greens`).
- US and UK names are aliases of one ingredient: `courgette` and `zucchini`, `aubergine` and `eggplant`, `double cream` and `heavy cream`, `plain flour` and `all-purpose flour`, `icing sugar` and `powdered sugar`, `cornflour` and `cornstarch`, `rocket` and `arugula`, `beef mince` and `ground beef`, `tomato purée` and `tomato paste`.
- `coriander` means the leaf, as in UK recipes, and is an alias of `cilantro`. The spice is `ground coriander` or `coriander seed`.
- A bare herb name means the fresh herb, except `oregano` and `bay leaf`, which are mostly sold dried. Dried herbs are their own ingredients.
- A word that names two different foods is left out, so the line stays flagged and a person decides: `pepper` (spice or vegetable), `red pepper` (a bell pepper in the UK, cayenne in older US recipes), `mustard` (seed, powder, or sauce).
- `pepper` is the exception that the parser settles, not the catalog (issue #439). The alias `pepper` points at `black pepper`, and the parser changes the item to `bell pepper` when the line counts the word as a vegetable. See "Pepper: spice or vegetable" in [ingredient-parsing.md](ingredient-parsing.md). A colour in front reaches the catalog by its own name: `red pepper` is `red bell pepper`, `green pepper` and `yellow pepper` are their bell peppers, and `orange pepper` is an alias of `bell pepper` (migration `20261129140000`).
- A few generic words resolve to the usual product: `oil` to `vegetable oil`, `flour` to `all-purpose flour`, `yeast` to `active dry yeast`, `broth` to `stock`.
- `grams_per_unit` is set only for the 27 rows the old seed carried. No other weights are given.
- No alias is also a name, no alias belongs to two ingredients, and no key is ambiguous to the matcher. `starter-catalog.test.ts` checks all three.

### Safe on a database that already has rows

Both inserts skip rather than change:

- An ingredient whose name exists is skipped (`on conflict (name) do nothing`). So is one whose name is already some ingredient's alias, so a person's alias keeps resolving where it did.
- An alias that exists is skipped (`on conflict (alias) do nothing`). So is one that equals an existing name.
- An alias whose ingredient was skipped attaches to the existing row of that name, if there is one.

No row is updated or deleted, and no grant, policy, or function changes. `packages/db/src/starter-catalog.test.ts` applies it twice, over seed rows and rows a person added, and as a table owner that is not a superuser.

### Changing the catalog

The migration is frozen once it merges, and so is the list it comes from. To add ingredients, add a new list and a new migration with the same insert pattern. Ingredients a person adds in the app are data, not code, and do not belong in any list.

## Buy-as kinds

The column and the starter values are in two migrations (#293): `20261122013000_grocery_buy_as.sql` adds the enum and the column, and `20261122013001_grocery_buy_as_starter.sql` sets the starter values. See [Grocery sync](grocery-sync.md#buy-as-kinds) for how the review step uses the kind.

Each catalog ingredient gets a nullable column `buy_as` of the new enum `grocery_buy_as`:

| Kind       | Meaning                                                 | Examples                         |
| ---------- | ------------------------------------------------------- | -------------------------------- |
| `pantry`   | Usually on the shelf. Unticked in the review step.      | Salt, ground cumin, olive oil    |
| `whole`    | Bought as one item, with no amount.                     | Milk, eggs, bread                |
| `measured` | Bought by the amount the recipes need.                  | Coriander, chicken thigh, carrot |
| Null       | Not decided. The review step shows it under "Not sure". | A new ingredient a person adds   |

- The kind is data, not code. Admins and editors change it in the review step ("Not sure" picker). The table grant and the admin and editor update policy on `canonical_ingredients` already allow this.
- A kind for one recipe line, different from the catalog, is an optional override on `recipe_ingredients.buy_as`, set in the recipe editor and never prompted (#304). The catalog stays the default. See [Grocery sync](grocery-sync.md#buy-as-kinds).

### Starter values

A new migration sets `buy_as` on catalog rows where it is null. It never changes a value that a person set. It updates only `buy_as`, so the rule "no row is updated" above still holds for every other column, and it holds for the earlier migrations, which stay frozen.

The values come from a reviewed list in `packages/core/src/catalog/buy-as.ts`, one ingredient per line. `pnpm --filter @beryl/core catalog:buy-as` writes the second migration from it, and `buy-as.test.ts` fails when the two differ. Like the catalog, the list and the migration are frozen once they merge. The list follows the rules below by `food_group` and `shelf_life_class`, then a short list of exceptions, each marked on its row. The counts are the rows of the two catalog migrations (676 in all).

| `food_group` | `shelf_life_class`    | Starter kind | Exceptions (in the list)                                                    |
| ------------ | --------------------- | ------------ | --------------------------------------------------------------------------- |
| `herb_spice` | `staple`, `long_life` | `pantry`     | None.                                                                       |
| `herb_spice` | `perishable`          | `measured`   | None. Fresh herbs stay `measured`; a recipe line can override (#304).       |
| `condiment`  | any                   | `pantry`     | `pesto`, `red pesto`, `guacamole` are `whole` (fresh).                      |
| `fat_oil`    | any                   | `pantry`     | None.                                                                       |
| `sweetener`  | any                   | `pantry`     | None.                                                                       |
| `nut_seed`   | any                   | `pantry`     | None.                                                                       |
| `grain`      | `staple`, `long_life` | `pantry`     | None.                                                                       |
| `grain`      | `perishable`          | `whole`      | None.                                                                       |
| `legume`     | any                   | `pantry`     | `hummus`, `seitan` are `whole`.                                             |
| `vegetable`  | any                   | `measured`   | `tomato paste`, `chipotle in adobo` are `pantry`.                           |
| `fruit`      | any                   | `measured`   | None. `lemon juice` and `lime juice` stay `measured` (override per recipe). |
| `protein`    | any                   | `measured`   | `egg`, `egg white`, `egg yolk` are `whole`; `protein powder` is `pantry`.   |
| `dairy`      | any                   | `whole`      | `butter` is `whole` (as the rule); `ghee` is `pantry`.                      |
| `beverage`   | any                   | `whole`      | `water` is `pantry`.                                                        |
| `other`      | any                   | Null         | Not in the list. Every row goes to "Not sure" until a person picks.         |

The starter values, by kind: 302 `pantry`, 108 `whole`, 254 `measured`, and 12 Null (the `other` rows), 676 in all.

A test checks that every name in the list is a catalog name in the migrations, and that each kind is one of the three values.

## Catalog cleanup

Issue: #378 (part 2). More, Ingredients (`/settings/ingredients`) is for admins and editors. The page is in `apps/web/app/(app)/settings/ingredients/`, its code in `apps/web/lib/catalog/`, the search in `packages/core/src/catalog/search.ts`, and the database in `supabase/migrations/20261126130000_catalog_usage.sql`.

- **Search.** One box searches names and other wordings (aliases). Every word of the query has to match a word of the name or alias: exactly, as a start, as a part, or within a typo (one for words of four to seven letters, two for longer; swapped neighbours count as one). The best match comes first. "chop" and "choped" find `chopped`; "zuchini" finds `courgette` through its alias `zucchini`. The search is a pure function, `searchCatalog`, with `it.each` tests. It runs in the page on the whole catalog (about 500 entries and 1,700 aliases, read in ranges of 1,000 so the API row limit never cuts the list).
- **Filter.** "Used by no recipe" shows entries with no recipe line. Without it the list runs A to Z.
- **Pages.** 25 entries a page, with Previous and Next. The search, the filter and the page stay in the address.
- **Recipes.** An entry that recipes use shows how many, with links to up to eight of them. A recipe appears once however many of its lines use the entry.
- **Delete.** An entry shows Delete only when it is unused. An unused starter entry with no aliases can be deleted, and it will not come back: the starter migration is frozen and runs once. Delete asks first (a plain confirm with Cancel), then calls `delete_unused_catalog_entry`.

### The unused rule

An entry is unused when no recipe line, no alias the entry owns, no preference, no grocery queue row and no grocery purchase points at it. This is the rule `import_run_removable_ingredients` uses for undo of an import (migration `20261126070000_import_runs.sql`), so the two agree. An entry that owns aliases is kept, because deleting it would delete the aliases and leave recipe text that matched them unmatched. This also means most starter entries, which have aliases, are kept even when no recipe uses them. The page says why ("Kept, because it has 3 other wordings of its own").

### The server refuses a used entry

Hiding the button is not the guard. The foreign keys from recipe lines, preferences and grocery rows are `on delete set null`, so a bare `delete` of a used entry would succeed and quietly unlink the recipes. The row-level policy alone cannot see those tables' use of the entry. So the web code never deletes with a table call. It calls `delete_unused_catalog_entry(p_id)`:

No role can delete from the table directly (#416). The migration `20261126160000_catalog_no_direct_delete.sql` dropped the delete policy and revoked the table-level `delete` grant from `authenticated`, so a crafted API call by an admin or editor is refused with `42501`. `service_role` never held a table right. The function and `undo_import_run` are `security definer` and owned by `postgres`, so they still delete.

- `security definer`, empty `search_path`, admin or editor checked inside (`42501` for anyone else).
- Locks the entry row (`for update`), then checks the five uses, then deletes. A concurrent save of a recipe line, alias or grocery row that points at the entry holds a key-share lock through its foreign key, so it either finishes first and is seen, or waits and fails its foreign key. There is no gap between check and delete.
- Raises `P0002` when the entry is gone and `55006` (object in use) when anything uses it. The page shows a plain notice for each.

### The view

`catalog_usage` is a `security_invoker` view: one row per entry with counts of recipe lines, distinct recipes, owned aliases, preferences, queue rows and purchases, and `unused`. It runs with the caller's rights, so row-level security applies, and it is used to list. It is not trusted for delete: the function re-checks on its own.

### Grants

| Object                        | `anon` | `authenticated` | `service_role` |
| ----------------------------- | ------ | --------------- | -------------- |
| `catalog_usage` (view)        | none   | `select`        | none           |
| `delete_unused_catalog_entry` | none   | `execute`       | none           |

Neither `authenticated` nor `service_role` holds `delete` on `canonical_ingredients`. The function revokes `execute` from `public`, `anon` and `service_role`, then grants `authenticated`, in the same migration. `packages/db/src/catalog-usage.test.ts` covers each kind of use (refused), the unused delete for admin and editor, a missing entry, and a person with no role, `anon` and `service_role` (all refused), and checks that the view and the function agree.

## Effect on flagged lines

Every line of the non-blind sets, run through `buildIngredientRows` as the app does. Flagged counts every review reason, not only `unmatched-item`.

| Set        | Lines | Flagged, empty catalog | Flagged, old seed | Flagged, starter catalog |
| ---------- | ----: | ---------------------: | ----------------: | -----------------------: |
| dev        |   221 |                   100% |             53.4% |                     5.0% |
| dev2       |   106 |                   100% |             72.6% |                     8.5% |
| dev3       |   329 |                   100% |             65.7% |                     6.1% |
| real2-tune |   268 |                   100% |             78.0% |                    12.3% |

`apps/web/lib/recipes/build-rows.test.ts` pins `real2-tune` at 33 of 268 flagged and fails above 25%. Most lines still flagged name two ingredients (`salt and pepper`), a word left out on purpose (`pepper`), or something that is not an ingredient (`kitchen twine`). The blind sets were not used to write the list.

The beef cut chuck is not in the list: the voice check in `apps/web/lib/voice/rules.ts` bans the word "chuck" in any string under `packages/core`, so a line such as `beef chuck roast` stays flagged.
