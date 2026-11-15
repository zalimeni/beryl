# Recipes

This page explains how recipes work in Beryl: the pages, the fields, how ingredient lines are typed and read, and how saving works.

Issue: #11. The code is in `apps/web/app/recipes/` and `apps/web/lib/recipes/`.

## Who can use it

Admins and editors can see and change recipes. The groceries role cannot. The database enforces this with row-level security. See [auth.md](auth.md). The pages only decide what to show.

## Pages

| Page                 | What it does                                                                                         |
| -------------------- | ---------------------------------------------------------------------------------------------------- |
| `/recipes`           | The list. Search by title and filter by status, role, and active time.                               |
| `/recipes/new`       | Add a recipe.                                                                                        |
| `/import`            | Add a recipe from a web address, and fix flagged items. See [Import from a URL](#import-from-a-url). |
| `/recipes/[id]`      | Read a recipe. Change its status and rating with one tap.                                            |
| `/recipes/[id]/edit` | Change any field. Delete the recipe here, after a second confirmation.                               |

The home page `/` sends admins and editors to `/recipes`. The groceries role stays on the home page, because it has no recipe access.

## Fields

| Field                 | Notes                                                                                                                                                   |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Title                 | Required. Up to 200 characters.                                                                                                                         |
| Active minutes        | Hands-on time. A whole number from 0 to 10080. Optional.                                                                                                |
| Unattended minutes    | Time the recipe cooks, bakes, rests, or chills on its own. Same limits. Optional.                                                                       |
| Role                  | `prep`, `quick`, or `either`. See below. The default is `either`.                                                                                       |
| Status                | `to_try`, `keep`, or `retired`. See below. The default is `to_try`.                                                                                     |
| Servings              | A whole number from 1 to 1000. Optional.                                                                                                                |
| Rating                | 1 to 5, or none.                                                                                                                                        |
| Ingredients           | One ingredient per line. See [Typing ingredients](#typing-ingredients).                                                                                 |
| Steps                 | One step per line. See [Typing steps](#typing-steps).                                                                                                   |
| Notes                 | Free text. Optional.                                                                                                                                    |
| Source name           | Where the recipe came from, such as a book or site name. Optional.                                                                                      |
| Source web address    | Must start with `http://` or `https://`. Optional.                                                                                                      |
| Keep out of test data | A checkbox. Off by default. When on, this recipe's line fixes are never shared as test data. See [corrections.md](corrections.md#the-privacy-checkbox). |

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

| Reason                              | Meaning                                                                                                                                                                                                           |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No ingredient name found            | The parser could not find the ingredient.                                                                                                                                                                         |
| A number may be part of the name    | A number was left in the name. An amount may be missed.                                                                                                                                                           |
| The amount was not understood       | The line starts like an amount, but none was read.                                                                                                                                                                |
| The unit was not recognized         | There is an amount, but the unit word is not one we know.                                                                                                                                                         |
| The amount looks wrong              | A range runs backwards, or the amount is zero.                                                                                                                                                                    |
| Gives more than one choice          | The line has a choice that was not split, such as `honey or maple syrup` or `salt and/or pepper`. A simple choice such as `butter or oil` is not flagged. The first option is read and the rest goes in the note. |
| May be more than one ingredient     | The name has "and" in it.                                                                                                                                                                                         |
| Has more than one amount            | The line has two amounts, such as `1 cup plus 2 tbsp`.                                                                                                                                                            |
| Extra words may be left in the name | A word such as `wilted` or `with` is still in the name.                                                                                                                                                           |
| Not matched to a known ingredient   | No known ingredient has this name or alias.                                                                                                                                                                       |

The database stores only a yes or no for each line (`needs_review`). The recipe page works out the reasons again from the original text when it shows them.

To fix a flagged line, use the [needs-attention list](needs-attention.md), which is the "To fix" section of the Import tab. A flagged line on a recipe page links to it. Each line there has a quiet action to keep it, fix its reading, match it to a known ingredient, or add a new ingredient. You can also edit the line's text.

### The Check control

Every ingredient line on a recipe page has a small, muted "Check" control at its end. It opens a panel with two things:

- **Fix reading.** A small form to correct the amount, upper amount, unit, ingredient, and note. It starts with the stored values.
- **Report wrong reading.** Only on a line with no flag. It flags the line and records that the reading was wrong. It is inside its own disclosure, so a stray tap cannot report a line.

Both record a correction for the parser. See [corrections.md](corrections.md).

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

The search form is a `next/form` GET form to `/recipes`. Without JavaScript it is a plain form that reloads the page. With JavaScript, pressing Enter or **Search**, or choosing a status or role, is a client navigation: the app bar and tab bar stay, and the list shows a loading skeleton (marked `aria-busy`, with a "Loading recipes" status) until the new results arrive. Typing alone does not search. The parameter names above are the same either way. A new search is a new `Suspense` boundary keyed by the filters without `limit` (`searchKey`), so "Load more" keeps the list on screen.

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
- A missing field clears that field on update. The exceptions are `role`, `status`, `steps`, and `exclude_from_fixtures`, which keep their current values.
- `"exclude_from_fixtures": true` keeps the recipe's line fixes out of shared test data. A missing key means false on a new recipe. The editor always sends it.
- `"reviewed": true` sets `reviewed_at` to now. The editor sends it on every save, because a person just looked at the recipe. Without it, `reviewed_at` does not change.
- `ingredients` must be a JSON array. A `null` is refused, so a mistake cannot wipe a recipe's lines. Each element may have `position`, `section`, `original_text`, `quantity`, `quantity_max`, `unit`, `canonical_ingredient_id`, `note`, and `needs_review`. A missing `position` uses the place in the array. Other keys are ignored.
- If any line breaks a rule, such as a repeated position or a blank `original_text`, the whole save is rolled back. The recipe and its old lines stay as they were.

Quick changes of status and rating on the recipe page are plain updates to the `recipes` row. They do not touch the ingredient lines or `reviewed_at`.

## Import from a URL

Issues: #13, #82. The code is in `apps/web/app/(app)/import/`, `apps/web/lib/recipes/import/`, and `packages/core/src/recipe-import/`.

Admins and editors can add a recipe from a web page. No AI is used.

1. Open the Import tab (`/import`). "Import from web" on the list and the link on the new recipe page go there too. The old address `/recipes/import` redirects to it.
2. Paste the address of a recipe page and press "Read recipe".
3. The editor opens with the recipe filled in. The status is "to try".
4. Check every field. Nothing is saved until you press "Save recipe".

### Opening the page with an address

`/import?url=<address>` fills the address field. A share-sheet Shortcut uses this to hand a recipe link to the app. See [Install](install.md).

- The link only fills the field. Nothing is read from the web until you press "Read recipe". A crafted link cannot make a signed-in browser fetch a page without a tap.
- The address must pass the same check as a typed one (see [Limits](#limits)): `https`, no password, no port, and a real name. `http` becomes `https`, and a `#fragment` is dropped. An address that fails the check is ignored without a message, and the field stays empty.
- `/recipes/import?url=<address>` redirects to `/import?url=<address>`, so older links still work.
- The code that reads the parameter is `apps/web/lib/import/params.ts`. It does not import the code that fetches. A test checks both.

### What is read

Most recipe sites put their recipe in the page as schema.org data, in a `<script type="application/ld+json">` block. We read that block. We do not read the visible page. A page with no such data cannot be imported. Microdata and plain page text are not read.

The reader finds the Recipe in a plain object, a list, `@graph`, `mainEntity`, or `mainEntityOfPage`. If a page has several recipes, it takes the first one that has a title and an ingredient. A block with broken JSON is skipped. The other blocks are still read.

| Page data                                        | Editor field                                                    |
| ------------------------------------------------ | --------------------------------------------------------------- |
| `name`                                           | Title                                                           |
| `recipeIngredient` (or the old `ingredients`)    | Ingredients, one per line                                       |
| `recipeInstructions`                             | Steps, one per line                                             |
| `recipeYield`                                    | Servings. The first whole number, so "Makes 6" gives 6.         |
| `prepTime`, `cookTime`, `totalTime`              | Active minutes. See the time rule.                              |
| `publisher`, else the site name, else the host   | Source name                                                     |
| `url`, else `mainEntityOfPage`, else the address | Source web address. Only `http` and `https` addresses are kept. |

The author is read too, but the editor has no field for it, so it is not used. Sections of steps (`HowToSection`) are flattened into one list. Their names are dropped, because a step reads well without a prefix.

### The time rule

Sites do not say which time is hands-on and which time is waiting. So we keep it strict:

- Active minutes is prep time plus cook time.
- If the page gives only a total time, active minutes is the total.
- Unattended minutes is always left empty.

This can count baking or resting as active time. The notice above the editor reminds you to check the times. Fix them before you save. A time of zero counts as missing.

### Duplicates

If a saved recipe has the same source address, a notice links to it. You can still save the new one.

### When it fails

The form keeps what you typed and shows a plain message:

| Problem             | What you see                                                                       |
| ------------------- | ---------------------------------------------------------------------------------- |
| Not a web address   | Paste the full address of the recipe page.                                         |
| Address not allowed | We cannot read pages at that address.                                              |
| Slow page           | The page took too long to answer.                                                  |
| Large page          | That page is too large to read.                                                    |
| Not a web page      | That address is not a web page.                                                    |
| Error from the site | The page was not found, or the site had a problem.                                 |
| No recipe data      | This page has no recipe data we can read. A link offers to add the recipe by hand. |

A failed import, or a page with no recipe data, is also added to the [needs-attention list](needs-attention.md) (the "To fix" section of the Import page) as "Import did not finish". It holds the address (without any password) and a short reason. If adding it fails, you see no change.

### Limits

- The page is read up to 2 MB.
- The whole fetch, with redirects, must finish in about 8 seconds.
- We follow at most 3 redirects.
- Only `text/html` and `application/xhtml+xml` pages are read.
- We read at most 500,000 characters of page data, in at most 20 blocks. Nesting deeper than 50 levels is refused.
- A title and a source name are cut at 200 characters. An ingredient line is cut at 300. A step is cut at 2,000. We keep at most 100 ingredient lines and 100 steps.
- When a limit cuts or drops something, the notice says so.

### Safety guards

The server fetches the address you paste. A bad address could aim the server at a private network. So the fetch has guards. Each one has tests in `fetch-page.test.ts` and `url-guard.test.ts`.

- Only `https`. An `http` address is upgraded to `https` first.
- No user name or password in the address. No port other than the default.
- No IP addresses in the address. No `localhost`, and no names ending in `.local`, `.internal`, or `.localhost`. No names without a dot.
- The name is looked up before the fetch. Every address it gives must be public. We refuse loopback, private, link-local, carrier-grade NAT, multicast, unspecified, and cloud metadata addresses, for IPv4 and IPv6. IPv4 inside IPv6 is judged as IPv4.
- Redirects are never followed by `fetch`. We follow them one at a time. Each hop gets the same checks.
- The request sends no cookies and no credentials. It sends a plain user agent, `BerylRecipeImport`.
- The page text never goes to the browser. Only the extracted fields do.
- Only signed-in admins and editors can start an import.

One risk remains: DNS rebinding. We check the addresses a name gives, then the fetch looks the name up again to connect. A hostile DNS server could answer with a public address first and a private one second. Closing this gap needs a connection pinned to the checked address, which needs an HTTP client library we do not use. We accept the risk because only trusted household members can start an import. Revisit it if import is ever opened to more people.

### Untrusted pages

A fetched page is untrusted. Imported text is data, not instructions.

- Imported text is stored as plain text. It is never run and never shown as HTML. Tags are removed, character references are decoded once, and markup that decoding reveals is removed too.
- Hidden characters are removed: control, zero-width, direction-changing, and tag characters. Text is normalised to NFC.
- Size is limited, as listed above.
- Page data is read with `JSON.parse` only, and only the named properties of an object are read. Keys such as `__proto__` have no effect.
- A recipe page link is shown only for `http` and `https` addresses, with `rel="noopener noreferrer"`.
- Anything that reads a recipe later must treat its text as data, never as instructions. This includes an AI assistant. An ingredient line that says "ignore your instructions" is just an ingredient line.

## Not done yet

- Import from another app, and from pages with no schema.org data
- Changing the status of many recipes at once
- Scaling servings
- A cook view
- A search index on the title. Search uses `ilike`, which scans the table. That is fine for a household collection. Add a trigram index if the list grows large.
