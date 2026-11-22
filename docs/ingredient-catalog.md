# Ingredient catalog

The catalog is the list of canonical ingredients (`canonical_ingredients`) and their other names (`ingredient_aliases`). Each ingredient will also carry a buy-as kind for groceries (see [Buy-as kinds](#buy-as-kinds)). A recipe line whose item matches no name or alias is flagged `unmatched-item` and shows in To fix. See [Ingredient parsing](ingredient-parsing.md#matching-and-rows) for how matching works.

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

Status: planned (#293). No migration is written yet. See [Grocery sync](grocery-sync.md#buy-as-kinds) for how the review step uses the kind.

Each catalog ingredient gets a nullable column `buy_as` of the new enum `grocery_buy_as`:

| Kind       | Meaning                                                 | Examples                         |
| ---------- | ------------------------------------------------------- | -------------------------------- |
| `pantry`   | Usually on the shelf. Unticked in the review step.      | Salt, ground cumin, olive oil    |
| `whole`    | Bought as one item, with no amount.                     | Milk, eggs, bread                |
| `measured` | Bought by the amount the recipes need.                  | Coriander, chicken thigh, carrot |
| Null       | Not decided. The review step shows it under "Not sure". | A new ingredient a person adds   |

- The kind is data, not code. Admins and editors change it in the review step ("Not sure" picker). The table grant and the admin and editor policies on `canonical_ingredients` already allow this.
- A kind for one recipe line, different from the catalog, is an optional override on `recipe_ingredients.buy_as`, set in the recipe editor and never prompted (#304). The catalog stays the default. See [Grocery sync](grocery-sync.md#buy-as-kinds).

### Starter values

A new migration sets `buy_as` on catalog rows where it is null. It never changes a value that a person set. It updates only `buy_as`, so the rule "no row is updated" above still holds for every other column, and it holds for the earlier migrations, which stay frozen.

The values come from a reviewed list in `packages/core/src/catalog/buy-as.ts`, written to SQL in the same way as the catalog (`catalog:sql`). The list starts from these rules by `food_group` and `shelf_life_class`. The counts are the rows of the two catalog migrations (675 in all). A person reviews every exception in the pull request.

| `food_group` | `shelf_life_class`    | Rows | Starter kind | Exceptions to check                                            |
| ------------ | --------------------- | ---: | ------------ | -------------------------------------------------------------- |
| `herb_spice` | `staple`, `long_life` |   68 | `pantry`     | None expected.                                                 |
| `herb_spice` | `perishable`          |   14 | `measured`   | Fresh herbs. Some may be `whole` (one bunch).                  |
| `condiment`  | any                   |   78 | `pantry`     | Fresh items such as fresh salsa.                               |
| `fat_oil`    | any                   |   18 | `pantry`     | Butter, if it is in this group, is `whole`.                    |
| `sweetener`  | any                   |   27 | `pantry`     | None expected.                                                 |
| `nut_seed`   | any                   |   25 | `pantry`     | Nuts bought by weight for one recipe may be `measured`.        |
| `grain`      | `staple`, `long_life` |   66 | `pantry`     | Flour, rice, pasta, oats. Some households buy pasta `whole`.   |
| `grain`      | `perishable`          |   29 | `whole`      | Bread, tortillas, fresh pasta.                                 |
| `legume`     | any                   |   19 | `pantry`     | Tins counted in a recipe ("2 tins") may be `measured`.         |
| `vegetable`  | any                   |  108 | `measured`   | None expected.                                                 |
| `fruit`      | any                   |   48 | `measured`   | Lemon juice in a bottle is a recipe-dependent case (override). |
| `protein`    | any                   |   90 | `measured`   | Eggs are `whole`. Tofu packs may be `whole`.                   |
| `dairy`      | any                   |   42 | `whole`      | Cheese bought by weight may be `measured`.                     |
| `beverage`   | any                   |   31 | `whole`      | Stock is a recipe-dependent case (override).                   |
| `other`      | any                   |   12 | Null         | Every row goes to "Not sure" until a person picks.             |

A test checks that every name in the list is a catalog name in the migrations, and that each kind is one of the three values.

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
