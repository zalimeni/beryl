# Recipes

This page explains how recipes work in Beryl: the pages, the fields, how ingredient lines are typed and read, and how saving works.

Issue: #11. The code is in `apps/web/app/recipes/` and `apps/web/lib/recipes/`.

## Who can use it

Admins and editors can see and change recipes. The groceries role cannot. The database enforces this with row-level security. See [auth.md](auth.md). The pages only decide what to show.

## Pages

| Page                 | What it does                                                           |
| -------------------- | ---------------------------------------------------------------------- |
| `/recipes`           | The list. Search by title and filter by status, role, and active time. |
| `/recipes/new`       | Add a recipe.                                                          |
| `/recipes/[id]`      | Read a recipe. Change its status and rating with one tap.              |
| `/recipes/[id]/edit` | Change any field. Delete the recipe here, after a second confirmation. |

The home page `/` sends admins and editors to `/recipes`. The groceries role stays on the home page, because it has no recipe access.

## Fields

| Field              | Notes                                                                             |
| ------------------ | --------------------------------------------------------------------------------- |
| Title              | Required. Up to 200 characters.                                                   |
| Active minutes     | Hands-on time. A whole number from 0 to 10080. Optional.                          |
| Unattended minutes | Time the recipe cooks, bakes, rests, or chills on its own. Same limits. Optional. |
| Role               | `prep`, `quick`, or `either`. See below. The default is `either`.                 |
| Status             | `to_try`, `keep`, or `retired`. See below. The default is `to_try`.               |
| Servings           | A whole number from 1 to 1000. Optional.                                          |
| Rating             | 1 to 5, or none.                                                                  |
| Ingredients        | One ingredient per line. See [Typing ingredients](#typing-ingredients).           |
| Steps              | One step per line. See [Typing steps](#typing-steps).                             |
| Notes              | Free text. Optional.                                                              |
| Source name        | Where the recipe came from, such as a book or site name. Optional.                |
| Source web address | Must start with `http://` or `https://`. Optional.                                |

Active time and unattended time are separate on purpose. A slow braise may need 20 active minutes and 3 unattended hours. The list shows both.

If a field is wrong, the form shows a short message next to it and keeps everything you typed.

## Typing ingredients

Type one ingredient per line. Write it the way a recipe would:

```
2 tbsp olive oil
1 onion, diced
1/2 cup rice
3-4 cloves garlic
```

A line that ends with a colon starts a section. The lines under it belong to that section:

```
For the sauce:
1 cup stock
1 tbsp flour
Topping:
2 tbsp parsley
```

A header can be `For the sauce:` or just `Sauce:`. Blank lines are ignored. A header named `Ingredients:` is a title. It ends the current section. It does not start one.

When you edit a recipe, the box shows each line's original text. Header lines are added where the section changes. Nothing you typed is lost. A section header may read slightly differently from how you first typed it (`For the sauce:` becomes `Sauce:`). It means the same section.

## How lines are read

When you save, each line is read by the parser in `@beryl/core`. See [ingredient-parsing.md](ingredient-parsing.md) for the rules. The parser finds:

- the amount, or a range such as `3-4`
- the unit, such as `tbsp` or `cup`
- the ingredient name, such as `onion`
- a note, such as `diced`

Then each name is matched to a known ingredient. The match uses the canonical ingredient list and its aliases. The app loads that list once for each save. A name that matches no known ingredient stays unmatched.

The original text is always kept as you typed it. The read fields are extra.

## Flagged lines

A line is flagged when the parser or the matcher is unsure. A flag means "worth a quick check". It does not mean the line is wrong.

A flagged line:

- still saves, always
- shows a small quiet note on the recipe page, such as "Check: Gives more than one choice"
- makes the recipe show "Some ingredients need a check" in the list

The reasons, in plain words:

| Reason                            | Meaning                                                   |
| --------------------------------- | --------------------------------------------------------- |
| No ingredient name found          | The parser could not find the ingredient.                 |
| A number may be part of the name  | A number was left in the name. An amount may be missed.   |
| The amount was not understood     | The line starts like an amount, but none was read.        |
| The unit was not recognized       | There is an amount, but the unit word is not one we know. |
| The amount looks wrong            | A range runs backwards, or the amount is zero.            |
| Gives more than one choice        | The line says "or", such as `butter or oil`.              |
| May be more than one ingredient   | The name has "and" in it.                                 |
| Has more than one amount          | The line has two amounts, such as `1 cup plus 2 tbsp`.    |
| Not matched to a known ingredient | No known ingredient has this name or alias.               |

The database stores only a yes or no for each line (`needs_review`). The recipe page works out the reasons again from the original text when it shows them.

To fix a flagged line, use the [needs-attention list](needs-attention.md). Each line there has a quiet action to keep it, match it to a known ingredient, or add a new ingredient. You can also edit the line's text.

## Typing steps

Type one step per line. Do not number them. The page numbers them for you. If you paste numbered steps such as `1. Chop` or `Step 2: Simmer`, the number at the start of each line is removed.

Blank lines are ignored. A stored step that has a line break inside it is shown on one line in the editor, so it stays one step.

## Statuses

| Status    | Meaning                                     |
| --------- | ------------------------------------------- |
| `to_try`  | Not cooked yet.                             |
| `keep`    | In regular rotation.                        |
| `retired` | No longer cooked. It stays in the database. |

Retiring is a status change. It does not delete anything. The list hides retired recipes by default. Choose "Retired" or "All" in the status filter to see them. You can change a status from the recipe page without opening the editor.

Deleting a recipe is separate. It is only on the edit page. It needs a second press on a red button. It removes the recipe and its ingredient lines for good.

## Roles

| Role     | Meaning                     |
| -------- | --------------------------- |
| `prep`   | Suits a batch prep session. |
| `quick`  | Suits a quick cook.         |
| `either` | Suits both.                 |

A recipe marked `either` suits both uses, so the role filter on the list includes it:

| Filter choice    | Shows recipes marked |
| ---------------- | -------------------- |
| Quick, or either | `quick` and `either` |
| Prep, or either  | `prep` and `either`  |
| Either only      | `either`             |
| Any (no filter)  | Every role           |

## Search and filters

The list is sorted by last change, newest first. The filters live in the web address, so you can bookmark a search.

| Filter             | Query string | Notes                                                                                              |
| ------------------ | ------------ | -------------------------------------------------------------------------------------------------- |
| Search             | `q`          | Matches part of the title. Case does not matter.                                                   |
| Status             | `status`     | `to_try`, `keep`, `retired`, or `all`. The default shows to try and keep.                          |
| Role               | `role`       | `prep`, `quick`, or `either`. `prep` and `quick` also show `either`. See [Roles](#roles).          |
| Max active minutes | `maxActive`  | Shows recipes with at most this many active minutes. Recipes with no active time set are left out. |
| Page size          | `limit`      | Starts at 20. "Load more" adds 20, up to 200.                                                      |

## How saving works

Saving a recipe replaces all of its ingredient lines. That must be all or nothing. A failed save must not leave a recipe with half its lines.

1. The form posts to a server action. It checks the role and checks every field with `zod`. If a field is wrong, the form comes back with messages. Nothing is saved.
2. The action reads the ingredients text with `parseIngredientBlock`.
3. It loads the canonical ingredient list and aliases once, and matches each line.
4. It builds the rows with `toRecipeIngredientRows`. A line that found no match gets `needs_review`.
5. It calls the database function `save_recipe` once. The function creates or updates the recipe, deletes the old lines, and inserts the new ones, all in one transaction.
6. The browser goes to the recipe page.

### The `save_recipe` function

`public.save_recipe(recipe jsonb, ingredients jsonb)` returns the recipe id.

- It runs as the caller (`security invoker`), so row-level security applies. Only admins and editors can use it. Only `authenticated` can run it. Signed-out requests cannot.
- If `recipe` has no `id`, it creates a recipe. If it has an `id`, it updates that recipe. If no row is updated, it raises `recipe not found`. This also covers a recipe that row-level security hides.
- A missing field clears that field on update. The exceptions are `role`, `status`, and `steps`, which keep their current values.
- `"reviewed": true` sets `reviewed_at` to now. The editor sends it on every save, because a person just looked at the recipe. Without it, `reviewed_at` does not change.
- `ingredients` must be a JSON array. A `null` is refused, so a mistake cannot wipe a recipe's lines. Each element may have `position`, `section`, `original_text`, `quantity`, `quantity_max`, `unit`, `canonical_ingredient_id`, `note`, and `needs_review`. A missing `position` uses the place in the array. Other keys are ignored.
- If any line breaks a rule, such as a repeated position or a blank `original_text`, the whole save is rolled back. The recipe and its old lines stay as they were.

Quick changes of status and rating on the recipe page are plain updates to the `recipes` row. They do not touch the ingredient lines or `reviewed_at`.

## Not done yet

- Import from a web address or from another app
- Changing the status of many recipes at once
- Scaling servings
- A cook view
- A search index on the title. Search uses `ilike`, which scans the table. That is fine for a household collection. Add a trigram index if the list grows large.
