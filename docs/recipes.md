# Recipes

This page explains how recipes work in Beryl: the pages, the fields, how ingredient lines are typed and read, and how saving works.

Issues: #11, #15, #33, #91, #136, #141, #306, #441, #442. The code is in `apps/web/app/(app)/recipes/` and `apps/web/lib/recipes/`.

## Who can use it

Admins and editors can see and change recipes. Nobody else can. The database enforces this with row-level security. See [auth.md](auth.md). The pages only decide what to show.

## Pages

| Page                 | What it does                                                                                                                                                                                                                                                                                                                                    |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/recipes`           | The list. Search by title or ingredient and filter by status, course, time, source, review, and tag, and sort by title or date added. Change the status of many recipes at once. Each card shows the recipe's picture, or its letter when it has none.                                                                                          |
| `/recipes/new`       | Add a recipe.                                                                                                                                                                                                                                                                                                                                   |
| `/import`            | Add a recipe from a web address or a Paprika file, and fix flagged items. See [Import from a URL](#import-from-a-url) and [Import from Paprika](#import-from-paprika).                                                                                                                                                                          |
| `/recipes/[id]`      | Read a recipe. Ingredients first (see [The recipe page layout](#the-recipe-page-layout)). Change its status with one tap, below the steps. Tick off steps and start timers (see [Ticking steps and timers](#ticking-steps-and-timers)). Each course and each tag links to the list filtered by it. The picture, if there is one, is at the top. |
| `/recipes/[id]/edit` | Change any field. Change or remove the picture (see [Changing a picture](#changing-a-picture)). Delete the recipe here, after a second confirmation.                                                                                                                                                                                            |

### The recipe page layout

Issue: #441. The page puts the ingredients first, so a phone shows them without a long scroll (flow F4 and F5). From the top:

1. The title.
2. One muted summary line: course, prep time, cook time, and status, such as `Main · 15 min prep · 25 min cook · Keep` (`recipeSummary` in `recipes/[id]/summary.ts`). Prep is the active time and cook is the unattended time. A part that is not known is left out. Course links and tags are not in the line.
3. "Start cooking", and the notices for a recipe that came in incomplete.
4. The batch chips in one row.
5. The Ingredients card. The heading carries "Serves 4" (or "Serves 4 · ×2 = 8").
6. "Fix with Claude", when a line needs fixing.
7. The Steps.
8. The details: the Status picker, the role, the courses and tags, last cooked and source, notes, the picture, then "Source data" and "Report this import".

**Add to groceries** and **Cooked today** are in a sticky action bar above the tab bar (`RecipeActionBar`, the shared `.sticky-actions` pattern in [Design](design.md#components)): two equal buttons. The bar is the last thing in the page, so it rests under the last content and never covers it. The message after Cooked today and the "Leftovers?" card show in the bar, above the two buttons. Focus mode hides Cooked today (its Done offers "Mark cooked") and leaves Add to groceries.

### Batch size

The recipe page has a row of batch chips above the ingredients: ×½, ×1, ×2, ×3, ×4. The default is ×1. Choosing one rescales the amounts at once, in the browser. The choice is not stored: a reload goes back to ×1.

- Only the leading amount of a line changes, so the wording stays as written. A range scales at both ends. The unit and a counted item agree with the new amount ("1 cup" at ×2 is "2 cups").
- Amounts round to a step a cook can measure: eighths below 1, then quarters and thirds up to 4, then halves up to 10, then whole numbers. They read as ½, ¼, ⅓, ⅔, ¾, ⅛ and whole numbers ("1½").
- A line with no amount is not changed. A flagged line is shown as written. A line whose amount is not at the start keeps its text and gets "(×2)".
- Units are not converted (see #292).
- When the recipe has servings, the Ingredients heading shows "Serves 4", and at another batch "Serves 4 · ×2 = 8". With no servings, only the chips show.

The scaling is `scaleLineText` in `packages/core/src/ingredients/scale.ts`.

"Add to groceries" sends the batch on the chip. It puts the recipe in the grocery basket at that batch and shows a confirmation sheet (#390, see [Grocery sync](grocery-sync.md#the-basket)). The review scales the amounts (see [Grocery sync](grocery-sync.md#batch-size)). The chip is still not stored. To keep a batch, set it on a planned meal (see [Meal plan](plan.md#batch-size)).

### Ticking steps and timers

Each step number on the recipe page is a tick box (`aria-pressed`, label "Step 3 done"). A ticked step shows a tick and its text is dimmed. "Reset steps" appears above the steps once one is ticked, and clears them all.

- Ticks stay on the device only: no database and no server action. They are kept in `sessionStorage` under `beryl:steps:<recipe id>`, so a trip to Plan and back keeps them. They are dropped 3 hours after the last change, or on reset. If storage is blocked, ticks work while the page is open and are not kept. The rules are in `packages/core/src/recipes/step-state.ts`.
- Ticking ingredient lines is not done.

A step that names a time gets a "Timer 20 min" button under its text. One tap starts a countdown. Several can run at once. The rules are in `packages/core/src/recipes/durations.ts`:

- Units: seconds, minutes and hours, in full or short (sec, min, mins, hr, hrs). A single letter (30s, 15m, 2h) counts only when it touches the number.
- Joined times add up: "1 hour 15 minutes", "1 hr and 30 mins", "1h30m". Also "1½ hours", "1 1/2 hours", "1.5 hours", "half an hour", "an hour", "a minute".
- A range uses its **lower bound**: "bake 25-30 mins" starts 25 minutes. Check at the lower time, and restart if needed. The upper bound could leave food overdone.
- A time of zero, or over 24 hours, gets no button.

Running timers show in a bar under the app bar. It stays in view while the recipe scrolls. Each has Pause or Resume, and Cancel. A timer stores its end time, in `sessionStorage` under `beryl:timers:<recipe id>`, and is dropped 3 hours after it ended. When one ends, the page shows an alert with Dismiss, plays a short beep (the sound is allowed after the first tap on a timer button), and vibrates where the browser supports it. A system notification is sent only if the person has already allowed notifications for the site. The page never asks.

iOS Safari stops timers in a background tab. The end time is kept, so when the page is shown again it catches up, and a timer that ended meanwhile shows as done. No alert sounds while the page is in the background.

### Cooking in focus mode

Issue: #33. A "Start cooking" button on the recipe page turns on focus mode, for cooking from the phone.

- **What changes.** The app bar, the tab bar, the feedback button, and every link in the page are hidden (`.cook-focus` on the body, in `cook-focus.css`). A slim strip at the top holds the recipe title (the page's `h1`) and **Done**. The ingredients and steps use larger text (`--text-cook`, 20px). Batch chips, step ticks, and timers work as before. Timers stay in view under the strip.
- **Address.** Focus mode is `?cook=1` on the recipe address, so a reload stays in it. Nothing is stored in the database. The helpers are in `lib/recipes/cook-focus.ts`.
- **Back gesture.** Start pushes a history entry. The back gesture (or browser back) pops it, and focus mode ends with the page still open. After a reload there is no pushed entry to pop, so Done and Escape rewrite the address in place.
- **Keeping the screen awake.** The page asks for a screen wake lock (`lib/recipes/wake-lock.ts`) and asks again when the page becomes visible, because the browser drops the lock when the page is hidden. Where the API is missing or refuses, a small note says "Your phone may sleep. Turn off auto-lock in Settings if needed." and cooking goes on. The lock is released when focus mode ends.
- **Done.** Done ends focus mode and shows "All done?" with **Mark cooked** (the same action as "Cooked today", which logs one meal, and may show the optional "Leftovers?" card, see [Plan](plan.md#leftovers-prompt)) and **Not now**. Escape on a keyboard, and the back gesture, leave focus mode without the prompt.
- **Focus.** Focus moves to Done when focus mode starts.

The home page `/` sends every member (admin or editor) to `/recipes`.

## Fields

| Field                 | Notes                                                                                                                                                   |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Title                 | Required. Up to 200 characters.                                                                                                                         |
| Active minutes        | Hands-on time. A whole number from 0 to 10080. Optional.                                                                                                |
| Unattended minutes    | Time the recipe cooks, bakes, rests, or chills on its own. Same limits. Optional.                                                                       |
| Role                  | `prep`, `quick`, or `either`. See below. The default is `either`.                                                                                       |
| Status                | `to_try` or `keep`. See below. The default is `to_try`.                                                                                                 |
| Servings              | A whole number from 1 to 1000. Optional.                                                                                                                |
| Ingredients           | One ingredient per line. See [Typing ingredients](#typing-ingredients).                                                                                 |
| Steps                 | One step per line. See [Typing steps](#typing-steps).                                                                                                   |
| Notes                 | Free text. Optional.                                                                                                                                    |
| How you buy it        | Optional, collapsed, under Ingredients. A kind for each ingredient line. See [How you buy it](#how-you-buy-it).                                         |
| Courses               | Chips to tick, any number. Optional. See [Courses](#courses).                                                                                           |
| Tags                  | Separated by commas, such as `soup, weeknight`. Optional. See [Tags](#tags).                                                                            |
| Source name           | Where the recipe came from, such as a book or site name. Optional.                                                                                      |
| Source web address    | Must start with `http://` or `https://`. Optional.                                                                                                      |
| Keep out of test data | A checkbox. Off by default. When on, this recipe's line fixes are never shared as test data. See [corrections.md](corrections.md#the-privacy-checkbox). |

Active time and unattended time are separate on purpose. A slow braise may need 20 active minutes and 3 unattended hours. The list shows both.

If a field is wrong, the form shows a short message next to it and keeps everything you typed.

## Tags

A tag is a short label that groups recipes, such as `soup` or `weeknight`. The editor has one Tags field: type the tags with commas between them.

- Tags are stored in lowercase, with runs of spaces made one space and none at either end. `Main  Dish` becomes `main dish`.
- A repeated tag is kept once. Empty parts, such as a trailing comma, are ignored.
- A tag has at most 40 characters. A recipe has at most 20 tags, counted after any course tags move out (see Courses). Over either limit, the form shows a message and saves nothing.
- A tag cannot hold a comma, because the comma separates tags.

The recipe page shows the tags as pills. Each pill links to the list filtered by that tag (`/recipes?tag=soup`). There is no screen to rename or delete a tag. Edit the recipes instead.

The rules are in `packages/core/src/paprika/tags.ts` (`normalizeTag`, `cleanTags`). The database checks the same rules with `public.is_tag_set(text[])`, in the check constraint `recipes_tags_valid`: at most 20 elements, each 1 to 40 characters, lowercase, no space at either end, no comma, no control character, and no repeats. The column is `recipes.tags text[] not null default '{}'`, with a GIN index for the filter.

## Courses

A course says what a recipe is for. The plan and the suggestions need to know which recipes can be a meal on their own and which only go with one. The fixed courses are:

| Course      | Meaning                                                                          |
| ----------- | -------------------------------------------------------------------------------- |
| `main`      | Can be a meal on its own.                                                        |
| `side`      | Goes with a main.                                                                |
| `dessert`   | Pudding or something sweet.                                                      |
| `breakfast` | Breakfast or brunch.                                                             |
| `baking`    | Bread, cakes, biscuits, and cookies.                                             |
| `snack`     | A bite between meals.                                                            |
| `drink`     | Drinks and cocktails.                                                            |
| `component` | Sauces, stocks, dressings, condiments, spice mixes, and marinades to keep ready. |

There is no "starter". A soup or a salad is `main`, `side`, or both.

A recipe can have more than one course, so a soup can be `main` and `side`. It can also have none. A recipe with no course is allowed, and shows no course on its page.

- **Editor.** A group of chips labelled "Course", just above Tags. Each chip is a checkbox, so tick as many as fit. With scripting off they are plain checkboxes. A draft kept on the device before courses existed counts as having none.
- **Recipe page.** The courses show above the tags. Each links to the list filtered by it (`/recipes?course=main`).
- **List.** A "Course" menu in the filters (query string `course`). It shows recipes that have that course, among others. Searching does not look at courses.
- **Connector.** `search_recipes` and `get_recipe` return `courses`, a list of course names, next to `role`. See [connector.md](connector.md).

### The tag rule

A tag that matches a course name or a known synonym, ignoring case, becomes that course and is dropped from the tags. So `Dinner, italian` gives the course `main` and the tag `italian`. The rule runs:

- when you save in the editor (`parseRecipeForm`, which every import also goes through),
- in the Paprika mapper, for each category (see [Categories](#categories)),
- once, in the migration `20261122020000_recipe_courses.sql`, on the tags of every recipe that already existed.

A tag that matches and a chip that is ticked for the same course give that course once. A tag such as `dinner party` is not a match: the whole tag must be a course name or synonym, after spaces are tidied. The rule runs before the 20-tag limit in both places, so a course tag after the 20th still becomes a course: 21 tags with `dinner` among them save 20 tags and the course `main`. The courses field in the editor is at most 200 characters.

The synonym map is in one place, `packages/core/src/recipes/courses.ts` (`COURSE_SYNONYMS`). The migration holds the same list as SQL for the one-off step, and a test in `packages/db/src/courses.test.ts` fails if the two differ.

| Course      | Names and synonyms                                                                                                                                          |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main`      | main, mains, main course, main courses, main dish, main dishes, dinner, dinners, supper, entree, entrees                                                    |
| `side`      | side, sides, side dish, side dishes                                                                                                                         |
| `dessert`   | dessert, desserts, pudding, puddings, sweet, sweets                                                                                                         |
| `breakfast` | breakfast, breakfasts, brunch                                                                                                                               |
| `baking`    | baking, bread, breads, cake, cakes, biscuit, biscuits, cookie, cookies                                                                                      |
| `snack`     | snack, snacks                                                                                                                                               |
| `drink`     | drink, drinks, beverage, beverages, cocktail, cocktails                                                                                                     |
| `component` | component, components, basic, basics, sauce, sauces, stock, stocks, dressing, dressings, condiment, condiments, spice mix, spice mixes, marinade, marinades |

### Storage

`recipes.courses` is `public.recipe_course[] not null default '{}'`. The enum `public.recipe_course` has the eight values in the order above. The check constraint `recipes_courses_valid` uses `public.is_course_set(recipe_course[])`: one dimension, no null, no repeats. The list filters with `courses @> array[course]`. The `recipe_list` view has `courses` as its last column.

## How you buy it

Each catalog ingredient has a default buy-as kind (see [Grocery sync](grocery-sync.md#buy-as-kinds)). A few ingredients differ by recipe: garlic as a head or a jar, stock as cubes or a carton. A line can carry its own kind, and the grocery review then uses it for that recipe only.

- **Editor.** A collapsed "How you buy it" control under the ingredients box. It never opens by itself and never asks. Inside, each ingredient line has a menu: "Catalog default" first, then pantry, whole, and measured in plain words. A line with a kind is named under the control while it is closed, and the summary counts them ("1 set").
- **Keyed by the line's text.** The ingredients are one block of text, so a kind belongs to a line's exact text and its place among lines with the same text (the second "garlic"). Changing a line's text drops its kind. Typing the same text again brings it back while the form is open. The kinds travel in a hidden `buyAs` field (JSON), so the draft on the device keeps them. A draft kept before this existed has no `buyAs`, and restoring it keeps the overrides the recipe has now, so it does not clear them.
- **Last save wins.** The editor sends the kinds it was opened with. An editor form opened before a "Just this recipe" change in the grocery review will, when saved, put its older kinds back. Reload the form first to see the current ones.
- **On the recipe page.** A line with its own kind shows a small marker after the text ("Pantry", "Whole", "Measured"). A line on the catalog kind shows none.
- **Storage.** `recipe_ingredients.buy_as` (`grocery_buy_as`, nullable; null means the catalog kind). The table's grants already cover it: admins and editors write it under the existing policies.
- **`save_recipe`.** A line may carry `buyAs`. The key absent keeps the kind of the old line with the same text and place. Null clears it. A kind sets it. Anything else fails with `22023`. The editor always sends the key for every line. The importers, the capture function, and the review step's "Remove from recipe" never send it, so a re-import keeps the overrides on the lines it keeps.
- **Removal and Undo.** "Remove from recipe" sends `buyAs` for each line that stays, so each keeps its own kind even when two lines read the same (removing the first of two identical lines does not hand its kind to the second). It returns the removed line's kind with the Undo text. Undo sends `buyAs` for every line, with the removed line's kind put back at its place.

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

When you save, every line is read again, except a line you fixed. A line you fixed with "Fix line", "Match to ingredient", "New ingredient", or "Looks right" keeps its amount, unit, ingredient, note, and flag, as long as its text is exactly the same. So you can change the title, the steps, or other lines without losing your fixes. If you change the text of a fixed line, even by one letter, it is a new line and is read again. "Report wrong reading" undoes the fix, so the next save reads that line again. The line stays flagged, though, so it stays in "To fix" until someone fixes it or presses "Looks right".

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
- makes the recipe show a marker in the list: "Some ingredients need a check", or "New ingredients to match" when every flagged line is only a new wording (see [Needs attention](needs-attention.md#one-rule-for-the-marker-and-the-badge))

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

To fix a flagged line, use the [needs-attention list](needs-attention.md), which is the To fix sub tab of Recipes. A flagged line on a recipe page links to it. Each line there has a quiet action to keep it, fix the line in the sheet, match it to a known ingredient, or add a new ingredient.

### Fix a line in the editor

Below "How you buy it", the editor has a collapsed "Fix a line" list. Each ingredient line (not a section header) has a "Fix" button, and a line the parser is unsure about says "Needs a check." It opens the same Fix line sheet, without "How you buy it" (the list above has it). Save rewrites that line of the text from the fields. Split replaces it with two lines. Nothing is stored until you save the recipe, and the usual save rules then apply (the changed line is read again and recorded as `line_edited`).

### Links to one line

`/recipes/<id>?fix=<line id>` opens the recipe with the Fix line sheet open for that line, and `&focus=ingredient` puts the cursor in the ingredient field. Closing the sheet takes the parameter off the address. `fixLineHref` and `readFixParams` in `lib/nav/redirects.ts` build and read these links. The grocery review's "Fix line" (#381) is to use `fixLineHref` and the sheet component.

### The edit icon and the flag

Issue: #442. Every ingredient line on a recipe page has one of two endings.

- **A line with no flag** has a small, muted edit icon at its end: a square with a pencil, in a 44px target, named "Edit <the line>" for a screen reader. It says nothing else, so a clean recipe shows no warning words. It opens a panel with two things:
  - **Fix line.** Opens the [Fix line sheet](needs-attention.md#fix-line): the original text, the amount, unit, ingredient pills, note, how you buy it, and a live "Will read as" preview. It starts with the stored values. Saving rewrites the line's text from the fields; because a fixed line is kept by its text, the new text keeps the fix.
  - **Report wrong reading.** It flags the line and records that the reading was wrong. It is inside its own disclosure, so a stray tap cannot report a line.
- **A flagged line** is a tinted row (`--caution-bg`, with a bar down the left edge). Below the text it says why in one short line, in `--caution` text, and has a **Fix** button. Fix opens the Fix line sheet for that line, in place, with the cursor in the ingredient field when the line only needs matching. There is no edit icon and no report form on a flagged line, since it is already flagged. After "Report wrong reading" the confirmation stays until the page is read again.

Both record a correction for the parser. See [corrections.md](corrections.md).

## Missing ingredients or method

Issue: #401. A recipe can come in, or be saved, with no ingredient lines or no steps. It must not look complete.

- **What counts as missing.** No ingredients: the recipe has no ingredient line with text. No method: `steps` has no step with text. An empty list, a list of blank steps, and blank (null) steps all count. A line cannot be blank, so only a missing line counts.
- **One part missing.** The recipe stays in the list with a marker, "No ingredients yet" or "No method yet". Its page shows a plain notice with the same words and an Edit link. It counts in the To fix badge.
- **Both missing.** The recipe is left out of the recipe list, search, the plan picker, and connector search. It shows in the To fix tab, in "Recipes with no ingredients or method", with Edit and Delete (see [Needs attention](needs-attention.md#recipes-with-no-ingredients-or-method)).

The view `recipe_list` has two last columns, `missing_ingredients` and `missing_steps`, and its `needs_review` is also true for a recipe with a missing part. The view does not hide anything, because To fix reads the hidden recipes from it. The hiding is one rule, `VISIBLE_RECIPES_OR` in `packages/core/src/recipes/search.ts`: a PostgREST `or` list that keeps a recipe when `missing_ingredients` or `missing_steps` is false. The list query (`listQuery` in `apps/web/lib/recipes/queries.ts`, which the plan picker also uses) and the connector search (`searchParams` in `packages/core/src/connector/tools.ts`) both apply it. A new reader of `recipe_list` that lists recipes must apply it too. The recipe page itself still opens a hidden recipe by its address.

## Typing steps

Type one step per line. Do not number them. The page numbers them for you. If you paste numbered steps such as `1. Chop`, `2) Stir`, `10 - Rest`, or `Step 2: Simmer`, the number at the start of each line is removed.

Blank lines are ignored. A stored step that has a line break inside it is shown on one line in the editor, so it stays one step.

## Statuses

| Status   | Meaning              |
| -------- | -------------------- |
| `to_try` | Not cooked yet.      |
| `keep`   | In regular rotation. |

You can change a status from the recipe page without opening the editor.

There was a third status, Retired, until #524. Migration `20261230162600_drop_retired_bulk_tags.sql` moved those recipes to `to_try`, without marking them reviewed or moving their `updated_at`. The `recipe_status` enum still holds `retired`, because removing a value means a new type, and the check constraint `recipes_status_not_retired` refuses it.

Deleting a recipe is separate. It is only on the edit page. It needs a second press on a red button. It removes the recipe and its ingredient lines for good.

## Roles

| Role     | Meaning                     |
| -------- | --------------------------- |
| `prep`   | Suits a batch prep session. |
| `quick`  | Suits a quick cook.         |
| `either` | Suits both.                 |

The list does not filter by role. Nearly every import has the default `either`, so the filter told you nothing (#514). The role stays on the recipe and in the editor, and the connector's `search_recipes` still takes `role`. An old `role=` address is ignored.

## Search and filters

The list is sorted by title by default. The filters and the sort live in the web address, so you can bookmark a search.

| Filter      | Query string | Notes                                                                                                                                                                                                                  |
| ----------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Search      | `q`          | Matches words in the title, source, notes, or ingredient lines. Case does not matter. See below.                                                                                                                       |
| Status      | `status`     | `all`, `keep`, or `to_try`. `all` is the default, is left out of the address, and shows every recipe. An old `status=active`, `retired`, or other value falls back to `all`.                                           |
| Time        | `time`       | `30` is "Under 30 min" and `60` is "Under 1 h". It uses active time and is strict: 30 active minutes is not under 30. A recipe with no active time shows only under "Any time". Old `maxActive` addresses are ignored. |
| Source      | `source`     | `instagram`, `paprika`, `link` ("Web link"), `shared` ("Shared from phone"), or `hand` ("Added by hand"). See [Source rule](#source-rule).                                                                             |
| Sort        | `sort`       | `title` (the default, left out of the address), `newest`, or `oldest`. The dates are when the recipe was added, `recipes.created_at`, which for an import is the import date. Ties end by id.                          |
| Review      | `reviewed`   | `no` shows recipes not reviewed yet (`reviewed_at` is empty). `yes` shows the rest.                                                                                                                                    |
| Tag         | `tag`        | Shows recipes with this tag. It is cleaned with the tag rules, so `Soup` finds `soup`. See below.                                                                                                                      |
| Course      | `course`     | Shows recipes with this course: one of the eight in [Courses](#courses). Anything else is ignored.                                                                                                                     |
| Select mode | `select`     | `1` turns on select mode. See [Change many at once](#change-many-at-once). It is not a filter.                                                                                                                         |
| Page size   | `limit`      | Starts at 20. "Load more" adds 20, up to 1000. A larger value is cut to 1000.                                                                                                                                          |

The search form is a `next/form` GET form to `/recipes`. Without JavaScript it is a plain form that reloads the page. With JavaScript, pressing Enter or **Search**, or choosing from a menu, is a client navigation: the app bar and tab bar stay, and the list shows a loading skeleton (marked `aria-busy`, with a "Loading recipes" status) until the new results arrive. Typing searches live: see [Live search and suggestions](#live-search-and-suggestions). The parameter names above are the same either way. A new search is a new `Suspense` boundary keyed by the filters without `limit` (`searchKey`), so "Load more" keeps the list on screen. The key leaves out `select` too, so entering select mode keeps the list on screen.

### Source rule

The database works out where a recipe came from, in the `recipe_list` view column `source_kind` (migration `20261130021500_recipe_list_source.sql`). The first match wins:

1. The recipe's `recipe_sources` row: `link`, `paprika`, `instagram`, or `shared`.
2. The import run that created the recipe (`import_run_recipes` with `kind = 'created'`, then `import_runs.source`), with the same four values. This covers recipes with no source row.
3. `recipes.source_url` is set and not blank: `link`.
4. None of these: no source, shown as "Added by hand" (`source=hand`).

The view also carries `created_at`, for the sort.

### Live search and suggestions

With JavaScript on, the search field is a combobox (`RecipeSearchBox`). About 200 ms after typing stops (`LIVE_SEARCH_DELAY_MS`), it calls `router.replace` with the form's fields and the new `q`, in a transition, with `scroll: false`. No page loads, and the address stays in step, so back, reload, and sharing work. Empty fields are left out of the address (`liveSearchHref`). Enter or **Search** still sends the form at once. Without JavaScript nothing changes. The page, not the box, runs the search, so live results use `listQuery`, with `VISIBLE_RECIPES_OR` and every other filter.

Suggestions complete the word being typed, from two letters. They come from a vocabulary that the box fetches once, on first focus, from `GET /recipes/suggestions` (JSON, `Cache-Control: private, max-age=60`, for members who may use the recipe pages, otherwise 401 or 403). `loadVocabulary` (`apps/web/lib/recipes/suggestions.ts`) builds it from the `recipe_list` rows that pass `VISIBLE_RECIPES_OR`, so a hidden recipe suggests nothing. It has three kinds of entry, each with the number of recipes it is in:

- **Word.** A word of a title or of an ingredient's canonical name.
- **Tag.** A tag of a recipe. Choosing it sets the tag filter.
- **Course.** A course of a recipe. Choosing it sets the course filter.

Ranking is `rankSuggestions` in `packages/core/src/recipes/suggest.ts`, run in the browser on each key, so there is no request per key. It matches the last word typed. Text that starts with it comes before text with a later word that starts with it. Then words come before tags, tags before courses, the commoner before the rarer, then alphabetical. A word typed in full is not offered again. At most 6 show. Choosing a word replaces the typed word and adds a space. Choosing a tag or a course takes the typed word out of the text.

The box follows the ARIA combobox pattern with list autocomplete: `role="combobox"`, `aria-expanded`, `aria-controls`, and `aria-activedescendant` on the field, and a `listbox` of `option`s. Down and up move through the options and wrap, Enter chooses the marked one (with none marked, it sends the form), and Escape closes the list. A hidden status says how many suggestions there are. If the vocabulary cannot be fetched, search works without suggestions, and the next focus tries again.

The plan picker has its own plain search form and does not share this box, so it is unchanged.

Search splits the text on spaces and uses the first 5 words. A recipe must match every word, each as part of a word anywhere in its title, source name, notes, or ingredient lines, so "chicken rice" finds a recipe with chicken in one line and rice in another. Steps are not searched. Each word is one `ilike` filter on the view's `search_text` column, with `%`, `_`, and `\` escaped so they match literally, and `*` removed (`searchPatterns`). PostgREST reads every `*` in an `ilike` value as `%`, even after a backslash, so a literal `*` cannot be matched. Removing it means "a*b" searches for "ab" and never matches "aXb". A word that is only `*` is dropped. The words go through the query builder as values, so commas and brackets in a search are plain text. The field is labelled "Search titles and ingredients".

The tag filter has no field. It comes from a tag pill on a recipe page. While it is on, the search card shows "Tag" and the tag, with a "Remove tag filter" link that keeps the other filters. The form carries the tag in a hidden field, so a new search keeps it. "Clear filters" removes it too. A tag that breaks the tag rules is ignored. The list asks for `tags` to contain the tag with the query builder's `contains`. The builder writes the array without quotes, so the tag is sent quoted, with `"` and `\` escaped (`tagArrayElement`), and a tag such as `null` stays text. Searching does not look at tags.

At 1000, with more recipes left, "Load more" gives way to "Showing the first 1000. Search or filter to see others."

The list is one query, except at 1000: that page needs 1001 rows, one more than PostgREST returns per request, so it takes two requests. The order is newest updated first, then by id, so a longer page always starts with the shorter one. It reads the view `recipe_list`, which has the columns the list shows and a `needs_review` marker that is true when any ingredient line of the recipe is flagged or a part is missing, and `unmatched_only`, the last column, which is true when every flagged line is only a new wording. It also has `search_text`, the lowercase title, source name, notes, and ingredient lines in order, joined by spaces; the list filters on it but does not read it. Its last columns, `missing_ingredients` and `missing_steps`, are described under [Missing ingredients or method](#missing-ingredients-or-method). Its other later columns are `tags`, for the tag filter, `courses`, for the course filter, and `image_path`. The view is `security_invoker`, so it runs with the caller's rights and row-level security on `recipes` and `recipe_ingredients` applies. Only `authenticated` can read it.

A recipe is reviewed once a person saves it in the editor. Changing its status, on the recipe page or in select mode, does not mark it reviewed. A recipe from a Paprika import starts not reviewed.

## Change many at once

Select mode sets the status of many recipes in one step, for example after a large import. It also adds or removes one tag on many recipes, for example to flag them for a later look.

1. Optionally choose **Review: Not reviewed yet**, and press **Load more** until the recipes you want are shown.
2. Press **Select** above the list. A tick box comes in on each row, and the row links pause. A tap anywhere on a row ticks it.
3. Press **Select all shown**, or tick rows one by one. The bar at the bottom says how many are selected.
4. Press **Keep** or **To try**. To tag them instead, see [Tag many at once](#tag-many-at-once).

The list refreshes in place and the ticks clear. The bar says how many changed, such as "Marked 50 recipes as keep." A status change does not mark a recipe reviewed, so with "Not reviewed yet" chosen the changed recipes stay in the list. Press **Done** to leave select mode. After an error the ticks stay.

The list is the same list in both modes, in either density. It is one markup, inside the bulk form (`BulkStatusForm`): each row holds a tick box (`PickBox`) that is disabled and hidden until select mode, and its title is a link until select mode, then the box's label (`PickTitle`). Select mode adds only the tick boxes and the bulk bar, so every row keeps its order, its picture, and its height, and the page keeps its scroll position (the Select link does not scroll). A roomy card shows the box over the corner of its tile. A compact row makes room for it at the start, so a long title may wrap a line sooner. The box comes in with a short fade and the bar slides up. Both are off with `prefers-reduced-motion`. Leaving select mode clears the ticks. The compact row is drawn in `recipe-results.tsx` with the same classes as `ListRow`, because `ListRow` has no tick box. Without JavaScript it is a plain form: the buttons still work, but there is no count and no "Select all shown".

The change is one call per 200 selected recipes to `public.set_recipes_status(recipe_ids uuid[], new_status recipe_status)`, which returns the number changed. You can select up to 1,000 recipes, the most the list shows. The app sends them in batches of 200 and adds up the counts. If a batch fails, the error says how many were changed before it, and the earlier batches stay changed.

- It runs as the caller (`security invoker`), so row-level security applies. Only admins and editors change any row. Only `authenticated` can run it.
- It changes `status` only. It never sets or clears `reviewed_at`, because a status change is not a review.
- It takes at most 200 ids, so the app batches larger changes. An empty list, a null id, a null status, or a nested array is refused, and nothing changes.
- An id that does not exist, or that row-level security hides, is skipped. A repeated id counts once.

### Tag many at once

1. Tick recipes in select mode, as above.
2. Press **Tag**. A panel opens with one box, **Tag name**, which suggests the tags in use. You can also type a new one, such as "bad title".
3. Press **Add tag** or **Remove tag**. Enter in the box adds the tag.

The bar says what happened, such as "Added “bad title” to 3 recipes.", and links to the list filtered by that tag. The ticks clear. After an error they stay. When the change empties a filtered list, the bar and its message stay.

The tag is cleaned as the editor cleans it: lowercase, single spaces, 1 to 40 characters. It cannot have a comma. Stored tags are all lowercase, so no two differ only by case. A recipe keeps its other tags and has at most 20. When one ticked recipe has no room, nothing in that call changes.

A tag that is a course word, such as "dinner", is refused when you add it. The editor would turn it into a course, and select mode never changes courses. Removing such a tag is allowed.

The change is a call to `public.set_recipes_tag(recipe_ids uuid[], tag text, present boolean)`, batched by 200 like the status change. It returns the number of recipes that changed. It runs as the caller (`security invoker`), only `authenticated` can run it, and it never writes `reviewed_at` or `courses`. A recipe that already has the tag (or, on removal, lacks it) is not written, so its `updated_at` stays.

## How saving works

Saving a recipe replaces all of its ingredient lines. That must be all or nothing. A failed save must not leave a recipe with half its lines.

1. The form posts to a server action. It checks the role and checks every field with `zod`. If a field is wrong, the form comes back with messages. Nothing is saved.
2. The action reads the ingredients text with `parseIngredientBlock`.
3. It loads the canonical ingredient list and aliases once, and matches each line.
4. It builds the rows with `toRecipeIngredientRows`. A line that found no match gets `needs_review`. Each row also carries the parsed `item` and `flag_only_unmatched`.
5. It calls the database function `save_recipe` once. The function creates or updates the recipe, deletes the old lines, and inserts the new ones, all in one transaction. A line a person fixed keeps its reading when its text is unchanged.
6. The browser goes to the recipe page, with `?saved=new` or `?saved=edit` in the address. See [Drafts on the device](#drafts-on-the-device).

### The `save_recipe` function

`public.save_recipe(recipe jsonb, ingredients jsonb)` returns the recipe id.

- It runs as the caller (`security invoker`), so row-level security applies. Only admins and editors can use it. Only `authenticated` can run it. Signed-out requests cannot.
- If `recipe` has no `id`, it creates a recipe. If it has an `id`, it updates that recipe. If no row is updated, it raises `recipe not found`. This also covers a recipe that row-level security hides.
- A missing field clears that field on update. The exceptions are `role`, `status`, `steps`, `exclude_from_fixtures`, `tags`, and `courses`, which keep their current values.
- `tags` is an array of text. A missing or null key keeps the current tags on update and gives none on a new recipe. The editor always sends it, so clearing the field removes the tags. A tag that breaks the rules fails the save (`recipes_tags_valid`).
- `courses` is an array of course names. A missing or null key keeps the current courses on update and gives none on a new recipe. The editor always sends it, so clearing every chip removes the courses. A name that is not a course fails the save (`22P02`), and so does a repeat (`recipes_courses_valid`). The function does not apply the tag rule. The editor and the importers do, before they call it.
- `"exclude_from_fixtures": true` keeps the recipe's line fixes out of shared test data. A missing key means false on a new recipe. The editor always sends it.
- Recipes have no rating (removed in #380). Only the listed keys are read, so a `rating` key from an older client is ignored and stores nothing.
- `"reviewed": true` sets `reviewed_at` to now. The editor sends it on every save, because a person just looked at the recipe. Without it, `reviewed_at` does not change.
- `ingredients` must be a JSON array. A `null` is refused, so a mistake cannot wipe a recipe's lines. Each element may have `position`, `section`, `original_text`, `quantity`, `quantity_max`, `unit`, `canonical_ingredient_id`, `note`, `needs_review`, `item`, and `flag_only_unmatched`. A missing `position` uses the place in the array. Other keys are ignored.
- If any line breaks a rule, such as a repeated position or a blank `original_text`, the whole save is rolled back. The recipe and its old lines stay as they were.
- A fixed line keeps its reading. A line is fixed when `fixed_at` is set. `fix_ingredient_line`, `resolve_ingredient_line` (and so `match_ingredient_line` and `create_ingredient_for_line`), and `record_line_correction` with `confirmed_right` set it to now, on the line the person acted on only. `record_line_correction` with `reported_wrong` clears it.
- Before it deletes the old lines, the function keeps the fixed ones, keyed by `original_text` and occurrence. The occurrence is the line's place among all lines with that exact text, by position: the first `salt` is 1, the second is 2. A new line with the same key takes the old line's `quantity`, `quantity_max`, `unit`, `note`, `canonical_ingredient_id`, `needs_review`, and `fixed_at`, whatever the caller sent. It also keeps the old lines that are flagged, have no `fixed_at`, and whose latest correction is `reported_wrong`. A new line with the same key takes what the caller sent, but `needs_review` stays true. The latest correction is the newest `parse_corrections` row of the recipe that links to the old line, or that is unlinked and has its text, so a report holds through more than one save. Every other line takes what the caller sent. `section` and `position` always come from the caller.
- `item` (the item the parser read) and `flag_only_unmatched` (the missing match was the only flag reason) come from the caller for every line, kept lines included, because they describe the parse of the text. `item` is stored lowercase with spaces collapsed, and null when blank; a missing `flag_only_unmatched` is false. `match_ingredient_line` uses both to match other lines with the same wording. A bulk match like that sets no `fixed_at`, so it does not make a line kept.
- The text is compared exactly, with no trimming or case folding. A line whose text changed takes the new reading.
- Lines still get new ids on every save. A `parse_corrections` row stays, with its text, reading, and recipe, but its `recipe_ingredient_id` becomes null, as before. Attention items point to the recipe, not to a line, so a save does not touch them.

Quick changes of status on the recipe page are plain updates to the `recipes` row. They do not touch the ingredient lines or `reviewed_at`, and neither does bulk status. Only a save in the editor marks a recipe reviewed.

## Drafts on the device

The recipe form keeps a draft in the browser's `localStorage`, so a phone that sleeps, a reloaded tab, or a lost connection during a save does not lose what was typed. Drafts stay on the device. They are never sent to the server, and they hold only the form's fields.

- The key is `beryl:recipe-draft:<recipe id>` when editing, and `beryl:recipe-draft:new` for a new recipe. A recipe from an import is a new recipe, so its draft is offered on `/recipes/new` too, and the other way round.
- A new recipe is compared with the empty form, not with the values it opened with. Each draft records `edited`: true once someone types, false for a draft seeded from an import. Opening a saved recipe to edit writes nothing until you change a field.
- A newer import wins, because it often follows a fix to the importer. When the form opens with imported values:
  - With no draft, or a draft that is not edited, the import replaces it at once, with no prompt. It is written straight away, so a closed tab or a reload offers the import on `/recipes/new`.
  - With an edited draft that matches the import, nothing changes.
  - With an edited draft that differs, a notice says there is an earlier draft with your changes on the device. **Use the new import** (the main button) fills the import and replaces the draft. **Keep my earlier draft** fills the form from the draft and leaves it as it was. Nothing is replaced until you choose, and nothing typed meanwhile is written over the draft.
- The version of the stored draft is 2. A draft in the first format has no `edited` flag and counts as edited, so it is never replaced without asking.
- The form writes the draft 500 ms after the last change, and at once when you press Save. When the values match what the form started with, there is nothing to keep, so the draft is removed.
- When the form opens and finds a draft that differs from its starting values, it shows a notice above the fields: "You have unsaved changes from earlier." **Restore** puts every field back as it was in the draft. While the notice is open, the form writes no draft, so typing before you choose cannot replace the earlier one. **Restore** then brings back the draft as it was. **Discard** drops the draft, keeps anything typed since the page opened, and writing starts again from those values. Pressing Save also ends the notice.
- A draft that is not valid JSON, has an unknown version, or lacks a field or the `edited` flag is treated as no draft. The next write replaces it.
- If the browser blocks storage or it is full, the form says so under the notice area: "This device is not keeping a draft. Save before you leave the page." The form still saves as normal.
- A successful save redirects. The action adds `saved=new` or `saved=edit` to the recipe page's address. A small client component on that page (`app/(app)/recipes/[id]/clear-draft.tsx`) removes the matching draft and then drops the flag from the address. A failed save keeps the draft.
- Signing out leaves drafts alone. They stay on the device, and the next visit to the form offers them (owner decision, #255). On a shared device, the next person signed in on that browser could see them.
- Deleting a recipe removes that recipe's draft when the delete form is sent.

The logic is in `apps/web/lib/recipes/draft.ts`, with tests beside it.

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

If a saved recipe has the same source address, a notice lists it. Each listed recipe says whether you have edited it, and has two buttons:

- **Replace** reads the page again on the server and replaces the saved recipe with it. See [Re-importing replaces](#re-importing-replaces).
- **Keep mine** goes to the saved recipe and changes nothing.

For a recipe you have edited, "Keep mine" is the main button. "Replace" first asks again, and says that your changes to the title, source, servings, times, ingredients and method will be overwritten.

You can still save the page as a new recipe in the editor below the notice. Replace is offered for edited and not edited recipes alike: pressing it is the choice. A page that shows only a preview cannot replace a recipe.

### When it fails

The form keeps what you typed and shows a plain message:

| Problem             | What you see                                                                            |
| ------------------- | --------------------------------------------------------------------------------------- |
| Not a web address   | Paste the full address of the recipe page.                                              |
| Address not allowed | We cannot read pages at that address.                                                   |
| Slow page           | The page took too long to answer.                                                       |
| Large page          | That page is too large to read.                                                         |
| Not a web page      | That address is not a web page.                                                         |
| Error from the site | The page was not found, or the site had a problem.                                      |
| No recipe data      | This page has no recipe data we can read. A link offers to add the recipe by hand.      |
| Paywalled page      | This recipe is behind a paywall, so we cannot read it. A link offers to add it by hand. |

A failed import, a paywalled page, or a page with no recipe data, is also added to the [needs-attention list](needs-attention.md) (the To fix sub tab of Recipes) as "Import did not finish". It holds the address (without any password) and a short reason. If adding it fails, you see no change.

### Paywalled and preview-only pages

Some sites show a preview and keep the rest behind a paywall. After the recipe is read, `detectPartialRecipe` (in `packages/core/src/recipe-import/detect-partial.ts`) checks the page for these signals, strongest first:

1. The page data says `isAccessibleForFree` is false, on the recipe, on the page, or on a part of the page with a `cssSelector`.
2. Subscribe or sign-in wording, with a recipe that has fewer than two steps. With no recipe, only wording that belongs to a paywall counts ("paid subscribers", "members only", "subscribe to continue"), so a newsletter box is not taken for a paywall. The check reads the whole page text, not only the area near the recipe.
3. A "this is a preview" marker. "Continue reading" counts only beside a recipe with fewer than two steps.

A full recipe with no `isAccessibleForFree: false` is never flagged, whatever else the page says. When a page is flagged:

- With no ingredients, the import fails as before, but the reason is "paywalled" and the message says the recipe is behind a paywall. The To fix item reads "Import found a recipe behind a paywall."
- With some ingredients, the editor opens with what was read, and a note says the recipe may be incomplete. When you save it, the recipe is saved as To try and not reviewed, and a To fix item ("Recipe is missing something") links to it. The recipe page shows "This recipe may be incomplete: the site shows only a preview." until you resolve that item in To fix.

Detection is a guess from the page. It can miss a paywall that gives no signal, and it can flag a page that is whole. Resolve the To fix item once you have checked the recipe.

### The picture

Issue: #325. See [Recipe pictures](#recipe-pictures).

The import also reads the address of the page's picture: the `image` of the recipe in the page data (a text address, a list, or an object with `url` or `contentUrl`), else `og:image`, else `twitter:image`. The address is only kept as text with the review form. Nothing in the browser loads it. When you press "Save recipe", the server fetches the picture and keeps a copy.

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

## Source data

Issue: #326. The code is in `apps/web/lib/recipe-sources/`, `apps/web/app/(app)/recipes/source-*`, `packages/core/src/recipe-import/reader-view.ts`, and the migration `20261126140000_recipe_sources.sql`.

Every imported recipe keeps what it was imported from, so a person can read it when debugging or fixing the recipe. A recipe from before this, and one typed by hand, has no source, and the link does not show.

### What each importer keeps

| Importer                       | Kind        | Content                                                                                                                                                      |
| ------------------------------ | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Link (Import, then the editor) | `link`      | The reader view of the fetched page. It travels from the import step to the save in a hidden form field.                                                     |
| Replace from the saved panel   | `link`      | The reader view of the page, read again on the server.                                                                                                       |
| Paprika file                   | `paprika`   | The recipe's export fields as readable text: name, source, address, servings, times, categories, description, ingredients, directions, notes. No photo data. |
| Instagram collection           | `instagram` | The caption and the post link. A post whose caption links to a blog keeps the caption, not the blog page.                                                    |
| Add recipes, Send to Beryl     | `shared`    | The reader view of the shared page, or the shared text of an Instagram post. Stored by `recipes_save_source`.                                                |

A re-import that saves or replaces a recipe writes the row again and moves `captured_at`. A recipe left alone because it was edited keeps its old source. The content is cut at 100,000 characters, and a line says so.

### The reader view

`readerView(html, pageUrl)` in `packages/core` turns a page into minimal Markdown. It is a small scanner, not an HTML parser, and its work is linear in the size of the page.

- It keeps the title, then the recipe's own data from the page's JSON-LD (servings, time, ingredients, steps), then the main text as headings, paragraphs, and lists. The text comes from the first `main` element, else the first `article`, else the page. A paragraph that repeats a recipe line or the title is left out.
- It drops scripts, styles, `noscript`, templates, frames, vector drawings, canvas, media, forms and their controls, navigation, footers, asides, dialogs, and the `head`. It drops elements marked hidden, with `aria-hidden`, with `display: none`, with a role of navigation, banner, complementary, or search, or with a class or id word for advertising, comments, sharing, newsletters, cookies, related links, sidebars, or menus. It drops HTML comments, images, link addresses, every attribute, `data:` addresses, and long runs of base64 text.
- Text is decoded once, and markup that decoding reveals is removed. Control, zero-width, and direction-changing characters are removed. A star or a backslash in the text is escaped, and a line that starts like a heading or a list item is escaped, so the page cannot shape the result.
- `plainTextToMarkdown(text)` does the same escaping for text that is not a page: one line for each line, nothing read as structure.

### The sheet

The recipe page shows a small "Source data" link near the bottom, below the notes. It also shows in the Fix line sheet and on To fix items whose recipe has a source. It opens a sheet (`components/ui/sheet.tsx`) with the kind, the address as a plain link with `rel="noopener noreferrer nofollow"` (only for `http` and `https`), the capture date, and the content. The content loads when the sheet opens, so a recipe page does not carry it.

The content is untrusted. `parseMarkdown` reads it into data (headings, paragraphs, lists, strong, emphasis) and `SourceMarkdown` draws that data as React elements. There is no `dangerouslySetInnerHTML`, no link made from the content, and no image. React escapes every string, so markup in the content shows as text.

### Storage

`public.recipe_sources` has one row for each recipe. The key is `recipe_id`, with a foreign key that cascades on delete. It holds `source_kind` (`link`, `paprika`, `instagram`, `shared`), `source_url` (`http` or `https`, at most 2,000 characters, or null), `content` (1 to 100,000 characters), and `captured_at`. Row-level security is on. Admins and editors read, as for recipes. No API role writes the table. Two definer functions write it, and each revokes execute from `public` and `anon`:

- `save_recipe_source(recipe, kind, url, content)`: `authenticated` only. Admin or editor, checked first. Called by the importers' server actions, best effort. It inserts or replaces the row.
- `recipes_save_source(device_token_hash, recipe, url, content)`: `service_role` only, for the `recipes` Edge Function. It checks the device as the other `recipes_*` functions do, writes kind `shared`, and only for a recipe made in the last ten minutes that has no source.

A recipe's source goes with the recipe: deleting a recipe, and so an import undo (see [Import log](import-log.md)), removes it by cascade. A reset of household data deletes the rows by name (see [Reset household data](reset.md)).

The link import sends its source through the browser, like the rest of the editor form. A member can post other text for their own recipe, as they can write any recipe text. The source is a debugging aid, not proof. The connector does not return source data.

## Recipe pictures

Issue: #325. The code is in `apps/web/lib/recipes/images/`, `packages/core/src/recipe-import/` (`find-image.ts`, `fetch-image.ts`, `sniff-image.ts`), and the migration `20261122220000_recipe_images.sql`.

A recipe can have one picture. A link import keeps the page's picture. An Instagram post that links to a recipe page keeps that page's picture too. A recipe added by hand has none. No AI is used.

### How it works

1. **Find.** The import reads the picture address from the page (see [The picture](#the-picture)). Only `http` and `https` addresses of at most 2,000 characters count.
2. **Carry.** The address goes to the review form as a hidden field, as text. The browser never loads it.
3. **Fetch.** When a new recipe is saved, the server fetches the address with `fetchRecipeImage`. It shares one guarded fetch with the page import (`fetchGuarded` in `fetch-page.ts`): the same address rules, the same resolved-address check, the same hand-followed redirects (at most 3), no cookies, and the same 8 second limit. The body is read up to 5 MB. A private address, a redirect to one, a page, or anything over 5 MB is refused. This is the fetch cap; the stored file is held to a smaller one (step 5).
4. **Check.** The bytes must start like a JPEG, PNG, or WebP. The type the site declares is not trusted. SVG and GIF are refused.
5. **Re-encode.** sharp (the library Next.js already uses, and it runs on Vercel) reads the picture and writes two new WebP files: the page size (at most 800 pixels wide, never enlarged) and a 160 pixel square thumbnail for the list. Metadata such as EXIF is dropped. A picture over 40 million pixels is refused, so a small file cannot unpack into a huge one. An upload and a fetched picture go through this same step with the same sizes, and the stored file must be 2 MB or less after the re-encode, or the picture is refused.
6. **Store.** Both files go to the private `recipe-images` bucket as `<recipe id>/<hash>.webp` and `<recipe id>/<hash>-thumb.webp`. The hash is the SHA-256 of the page-size file. `recipes.image_path` holds the first path. It must start with the recipe's own id (a check on the column).

A picture that cannot be kept never stops the save. The recipe is saved without it, and the server logs a short reason code (never the address). The fetch happens on save and not on import, so reading a page and then leaving it leaves nothing in storage.

### Showing it

- **List.** A roomy card shows the thumbnail in place of the letter tile. A recipe with no picture keeps the letter. The compact rows show neither. Select mode keeps the pictures.
- **Recipe page.** The picture is at the top, under the title, in a 3 by 2 frame with the card outline.
- Both use plain `img` elements with an empty `alt`, because the title already names the dish. They do not use `next/image`: the address is signed and changes on every load, so an image proxy would add a way to fetch any host and a cache that never hits.
- The server makes a signed address for each picture on each page load, with `createSignedUrls`. It is valid for one hour. The server uses the signed-in member's own client, so the storage policy decides who gets one.
- The content security policy allows images from this site, from `data:`, and from the Supabase origin (read from `NEXT_PUBLIC_SUPABASE_URL`). Other sites are not allowed. See [Security headers](security.md).

### Changing a picture

Issue: #336. The edit page has a Picture section under the form. Each button is its own form with its own server action (`edit/picture-actions.ts`), apart from the recipe form, so changing a picture never saves or drops the text being edited. Only admins and editors can use them, and the table and storage policies enforce that. No migration was needed: the same `image_path` column, bucket, and policies are used, through the signed-in member's own client. The secret key is never used.

- **Remove picture.** Clears `image_path`, then deletes every file in the recipe's folder. The row is cleared first, so the picture is gone from the pages even if a file cannot be deleted.
- **Fetch picture from the link.** Shown when the recipe's source is a web address. The server fetches that page with `fetchRecipePage`, reads the picture address with `findRecipeImageUrl`, and fetches the picture with `fetchRecipeImage`. Both are the guarded fetch of the import (https only, no private addresses, resolved addresses checked, hand-followed redirects, size and time limits). Then the picture is re-encoded like any other. A page with no usable picture says so and keeps the old picture.
- **Upload from this device.** The file field has no `capture` attribute, so the phone offers the photo library and files, not the camera. The form is drawn only once the page is live (without JavaScript it says so), so a full-size native post never hits the body limit. The browser first shrinks the photo (at most 1,600 pixels on the long side, JPEG) so it fits the server action body limit of about 1 MB. That is a convenience, not a check. The server checks the size (2 MB at most; the shrunk photo is far under that, and the body limit is not raised), reads the type from the bytes (JPEG, PNG, or WebP: the file name and declared type are ignored, SVG and GIF are refused), and re-encodes it with sharp, which drops EXIF and GPS data and limits pixels to 40 million. A browser that cannot read the photo (some HEIC files) sends it as it is, and it will probably be refused as too big.
- **Replacing.** The new files are stored first, then `image_path` is changed, then the old files are deleted (`removeRecipeImagesExcept`). A failure at any step leaves the old picture showing. If the row cannot be changed, only the files this call created are removed. A file that cannot be deleted stays private.

### A picture asked for by a share

Issue: #432, #500. When a share replaces an untouched recipe that has no picture, or saves a new recipe, the page may have a picture. The recipes Edge Function has no storage rights, so `recipes_replace_recipe()` only sets `recipes.picture_wanted_at` (when the replace wrote something, and the flag is not set already). An unchanged recipe writes nothing, so it asks for nothing. `recipes_save_recipe()` sets the same flag on a recipe it saves for the first time, so a new share gets its picture too (a link already saved is returned as it is and is not flagged).

The recipe page does the rest. When an admin or editor opens a recipe with the flag set, it calls `fulfilPictureWanted()` (`lib/recipes/images/wanted.ts`) after the response is sent (`after()`), so the page never waits on the source site. The picture shows from the next view. The call clears the flag first, in one update that must still match a flagged row, then fetches the picture from the recipe's link with the same path as "Fetch picture from the link" and only if there is still no picture (`onlyIfNone`). Clearing first means one attempt per flag: a failure never retries on its own, and two views do not both fetch. A later share of a changed page can set the flag again. Editors clear and set nothing else: the flag is an ordinary column under the recipes update policy.

### Access

The bucket is private. Policies on `storage.objects`, all for the bucket `recipe-images` and the role `authenticated`:

| Action | Who                                                                                         |
| ------ | ------------------------------------------------------------------------------------------- |
| Read   | Members with the role admin or editor                                                       |
| Add    | Members with the role admin or editor                                                       |
| Delete | Members with the role admin or editor                                                       |
| Update | Nobody. A file's name holds its hash, so a picture is added and deleted, never overwritten. |

`anon` has no policy, so it can read and write nothing. A signed-in user who is not a member gets nothing. The bucket accepts only `image/jpeg`, `image/png`, and `image/webp`, up to 5 MiB a file.

### Deleting

Deleting a recipe removes its picture files too. The app does this through the Storage API after the row is deleted. It lists the recipe's folder and removes every file in it. A database trigger would not do: deleting a `storage.objects` row by SQL leaves the stored bytes behind. If the file removal fails, the recipe is still deleted, and a leftover file stays private. A test covers both.

### Limits

| What                | Limit                           |
| ------------------- | ------------------------------- |
| Picture, as fetched | 5 MB, JPEG, PNG, or WebP        |
| Picture, uploaded   | 2 MB, JPEG, PNG, or WebP        |
| Stored file         | 2 MB, after the re-encode       |
| Pixels read         | 40 million                      |
| Fetch time          | About 8 seconds, with redirects |
| Redirects           | 3                               |
| Page-size file      | 800 pixels wide at most         |
| List thumbnail      | 160 by 160 pixels               |
| Signed address      | One hour                        |

### Not done yet

- **Add recipes** (`capture`). It needs a function the `service_role` can call to store the file and set `image_path`. That is a separate piece of work.
- **Changing or removing a picture** on the edit page.
- **A backfill** for many recipes at once. The More page for it was removed. An older recipe gets a picture one at a time, with "Fetch picture from the link" in the editor.

### Untrusted pages

The picture address and the picture itself come from an untrusted page. The address is data, not an instruction. It is fetched only through the guarded fetch, and what is stored is a file we wrote, not the bytes the site sent.

## Import from Paprika

Issue: #14. The code is in `apps/web/app/(app)/import/` (`paprika-*`), `apps/web/lib/paprika/`, and `packages/core/src/paprika/`.

Admins and editors can bring a whole Paprika collection into Beryl in one go. No AI is used.

### How to import

1. In Paprika, export your recipes in the "Paprika Recipe Format". On a phone or tablet: menu, Settings, Export Recipes, choose "Paprika Recipe Format", then Export. On a computer: File, Export, then choose "Paprika Recipe Format". The file ends in `.paprikarecipes`.
2. Open the Import tab and find "From Paprika".
3. Choose the file.
4. Choose a status for the whole batch: Keep or To try. The default is Keep.
5. Tick "Keep these recipes' lines out of shared test data" if you want that. See [The privacy checkbox](#the-privacy-checkbox-for-a-batch).
6. Press "Import recipes". The page shows "Reading file", then "Importing 40 of 312". Press "Cancel import" to stop sending more.
7. A summary shows how many recipes are new, replaced, kept because you edited them, skipped, and failed, and how many pictures were added. It also says how many recipes had warnings, such as no readable time.
8. If the file listed recipes you have edited, a review step follows. See [Re-importing replaces](#re-importing-replaces).

The import runs in the background: you can use other pages while it does. Closing or reloading the app stops it, and Import then offers to carry it on. See [Background imports](import-log.md#background-imports).

While an import runs, the page asks the device to keep the screen on (the Screen Wake Lock API). The lock is given up when the import finishes or fails, and asked for again if the page is hidden and then shown. Where the browser does not support it, nothing changes, and the page still says to run the import again if the screen sleeps.

The file picker has no `accept` list. iOS often does not know the `.paprikarecipes` type, and a list of unknown extensions can grey the file out in the Files picker. The file is checked when it is read, so a wrong file gets a plain message instead.

You can also choose a single `.paprikarecipe` file. Paprika's own help says one recipe is shared as a `.paprikarecipes` file. A bare `.paprikarecipe` is one entry taken out of such a file. We read both. The file type is found from the first bytes in the file, not from its name.

Without JavaScript the section only says that it needs JavaScript. The link import still works.

### The file format

We checked the format against public sources. Details are in [Sources](#sources).

- A `.paprikarecipes` file is a zip archive. Each entry is a `.paprikarecipe` file.
- A `.paprikarecipe` file is gzip-compressed JSON. It holds one recipe.
- The JSON has fields such as `name`, `ingredients` (one text with line breaks), `directions`, `notes`, `description`, `servings`, `prep_time`, `cook_time`, `total_time`, `source`, `source_url`, `categories`, `difficulty`, `nutritional_info`, `uid`, `created`, and `hash`. Photos are `photo`, `photo_data`, and `photo_large`. The photo data is base64 text inside the JSON, so a file can be tens of megabytes.
- Zip entries may be stored or deflated. We read both.

We did not have a real export to test with, and the file picker has not been tried on an iPhone yet (issue #105). The tests use small archives made in code, from invented recipes.

### How the file is read

The file never goes to the server whole. A server request body is limited to a few megabytes. So the browser does the heavy work.

1. The browser reads the file in slices. It finds the zip directory at the end of the file. It never loads the whole file into memory.
2. It reads one entry at a time. It unpacks the entry with the browser's `DecompressionStream`, then parses the JSON.
3. It keeps eleven text fields and the categories, and drops the rest at once. The photo is read at that moment (`readPaprikaPhoto`) and held in the browser only. It never goes in a batch.
4. It sends the recipes to the server in small batches. A batch has at most 15 recipes and about 200,000 characters. The server accepts at most 20 recipes in a batch.
5. The server checks the batch, maps each recipe, and saves new ones, replaces saved ones that were not edited, and leaves edited ones for the review step. It answers with the counts and the recipes that may take a picture. Then the browser uploads those pictures one at a time (see [Paprika photos](#paprika-photos)) and sends the next batch.

The browser needs `DecompressionStream` with `deflate-raw`. That means Safari 16.4 or newer, and current Chrome, Edge, and Firefox. An older browser gets a plain message.

If you cancel, or the phone sleeps, or the network stops, no further batches are sent. What was saved stays saved. Run the same file again: nothing is added twice, and the second run changes nothing that the first did not.

### What is read

| Paprika field               | Beryl field                                                                                                      |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `name`                      | Title                                                                                                            |
| `ingredients`               | Ingredient lines, one per line. Section headers such as "For the sauce:" stay as lines, as the editor keeps them |
| `directions`                | Steps. Split the same way the editor splits pasted steps. A leading step number is removed                       |
| `description` and `notes`   | Notes. The description comes first                                                                               |
| `servings`                  | Servings. The first whole number, so "Serves 4-6" gives 4                                                        |
| `prep_time` and `cook_time` | Active minutes, added together                                                                                   |
| `total_time`                | Active minutes, only when there is no prep or cook time                                                          |
| `source`                    | Source name                                                                                                      |
| `source_url`                | Source web address. Only `http` and `https`. A user name, password, and `#fragment` are removed                  |
| `categories`                | Courses and tags. See below                                                                                      |

Every imported recipe has the role "either". Unattended minutes is left empty, as in the [time rule](#the-time-rule) for web pages. The status is the one you chose. Each recipe is saved as "not yet reviewed" (`reviewed: false`), so it can be found later.

#### Times

Paprika times are free text. The reader accepts "15 min", "1 hr 20 mins", "1 hour", "1.5 hours", "1 1/2 hours", "30-40 minutes" (the larger end), "about 20 minutes", "an hour", `PT20M`, and a plain number (which means minutes). It rejects anything else, such as "overnight", "20 min 1 hr", or more than 7 days. A time of zero counts as missing.

If no time can be read, the mapper adds a warning. Warnings are not stored, and the summary does not list them. It only counts the imported recipes that had at least one warning. Check the times when you open a recipe.

#### Categories

Paprika's `categories` is a list of names. The [tag rule for courses](#the-tag-rule) runs first, on every category: a category that is a course name or synonym becomes a course and is not a tag, so `Dinner, Italian` gives the course `main` and the tag `italian`. Each other category becomes a tag with the [tag rules](#tags): markup is removed, then it is made lowercase with single spaces, and repeats are merged. The file is untrusted, so the browser keeps at most 50 categories, each cut to 200 characters, and the server checks those limits again. A category that cannot be a tag (over 40 characters, or with a comma) is left out, and so are those past 20. The import does not fail. The mapper adds a warning such as "2 categories were left out.", so the recipe counts in the summary's "had warnings" line.

#### What is not read

Nutrition, difficulty, and everything else in the file are ignored. The photo is stored, as a separate step. See [Paprika photos](#paprika-photos).

### Duplicates

A recipe matches a saved recipe, in any status, when it has:

1. the same source web address, with or without a trailing slash, or
2. the same title and the same source name.

The address is tried first. The title and source name are used only when the file's recipe or the saved recipe has no address. When both have addresses and they differ, they are different recipes, and the file's recipe is added as new. Titles and names are compared with spaces trimmed and collapsed and with case ignored. A recipe with no source name matches a saved recipe with no source name.

A match is no longer skipped. It is replaced, or asked about. See [Re-importing replaces](#re-importing-replaces). Two cases are still skipped, and counted as skipped: a recipe that appears twice in one batch, and a recipe that matches more than one saved recipe (nothing says which to replace).

The server does this with a few queries for the whole batch, not one per recipe. The title lookup matches the whole title without regard to case. If that query fails, it falls back to exact titles. A title that was changed after the first import, such as an edit of the wording, is a different recipe.

### Re-importing replaces

Issue: #334. Owner decision, 22 November: importing a recipe that is already saved replaces it, so that fixes to the import (parser, catalog, pictures) reach recipes imported earlier. This holds for Paprika, a link, and Instagram (#358). Add recipes is not done yet.

**How "edited" is decided.** From data already stored, with no extra column. A recipe is edited when any of these is true:

1. It was saved in the editor after it was created: `reviewed_at` is later than `created_at`. The first save sets both in one transaction, so a link import saved once in the editor is not edited, and a bulk import, which leaves `reviewed_at` empty, is not edited until someone saves it.
2. A row in `parse_corrections` names the recipe: a line was fixed, confirmed, matched, or reported in To fix.
3. A line has `fixed_at` set.

If a time cannot be read, the recipe counts as edited (fail closed). A status change, a cooked log entry, and a plan entry are not edits.

**Bulk imports ask more.** A Paprika or Instagram import always saves with `reviewed` off, so any set `reviewed_at` means a person or a link import made the recipe. A bulk import therefore asks about every recipe with a `reviewed_at` set (`needsAsk`), and about those with line work. This keeps a hand-typed recipe, saved once, from being replaced as if it were a copy. The link panel uses the first rule only, because a link import's own first save is an editor save.

**What is replaced.** Title, source name and address, servings, active time, method, and the ingredient lines. The lines are read again with the current parser and catalog, so the To fix items they raise are refreshed and the old ones for those lines are gone. A line that was fixed in To fix and has the same text keeps its fix (that is `save_recipe`'s own rule). The save goes through `save_recipe` with the same recipe id, with `reviewed` off, and without recording the new lines as edits (`replaceRecipe` in `apps/web/lib/recipes/mutations.ts`). So `reviewed_at` does not move, and a replaced recipe is not made "edited" by the replace.

**What is kept.** The recipe id, so plan entries, the cooked log, and share links stay. Status, role, the privacy switch, and the unattended time. Notes: the import's notes are used only when the recipe has none. Tags and courses: the recipe's own, plus any the import adds. The picture: kept, unless the import brings one and the recipe has none (see [Paprika photos](#paprika-photos)).

**Paprika: the review step.** A recipe that matches an edited one is left as it is and counted as "kept". When the run ends, the summary shows "Recipes you have edited". Each one has "Replace" and "Keep mine" (the default is "Keep mine"), and there are "Replace all" and "Keep all" buttons. The last button says how many will be replaced. The browser then reads the file again for those recipes only, and sends them marked "replace edited". The server never replaces an edited recipe without that mark. Choosing "Keep mine" changes nothing. An edited recipe stays edited, so the next import of the same file asks again.

**Link: the panel.** See [Duplicates](#duplicates).

**Same file twice.** The second run adds nothing. Before it writes, the server compares the merged values and the re-read lines with what is stored. When they are equal it writes nothing, so `updated_at` does not move, and the summary counts the recipe as "Already up to date". If one file lists the same recipe in two batches, the later one wins.

### Paprika photos

A photo is stored on a recipe the run saved or replaced, when the recipe has no picture. A recipe that already has a picture keeps it.

1. The server answers each batch with the recipes that may take a picture: new ones, and replaced ones with no picture.
2. For each, the browser sends the photo it held for that entry, alone, in its own request (`addPaprikaPhotoAction`). A request body is kept to about 1 MB, so a photo over 900,000 bytes is first made smaller in the browser (at most 1,600 pixels on the long edge, JPEG). If that cannot be done, the photo is counted as one that could not be added.
3. The server checks the bytes by content (JPEG, PNG, or WebP, 5 MB at most), re-encodes them like any other picture, stores them, and links them only if `image_path` is still empty (`attachRecipeImageBytes`).
4. The summary says how many pictures were added, and how many could not be.

A failed picture never fails the recipe.

### Problems

- A recipe that cannot be saved, has no title, or could not be read from the file is added to the [needs-attention list](needs-attention.md) as "Import did not finish". The item holds the recipe title, its place in the file, and a short reason. It holds no file contents. At most 10 items are added for each batch. Every failure is still counted.
- One failure never stops the others.
- Lines the parser is unsure about are flagged as usual. See [Flagged lines](#flagged-lines). The summary counts the recipes that have some, and links to "To fix".
- The page refreshes the layout after each batch, so the count on the Recipes tab stays right.
- The summary links to the recipes list filtered to the status you chose and the Paprika source, newest first, so the import is at the top. There is no filter for "this import". The list's **Review: Not reviewed yet** filter shows imported recipes that no one has reviewed, and [select mode](#change-many-at-once) sets the status of many at once (it does not mark them reviewed; opening and saving each recipe does).

### The privacy checkbox for a batch

The checkbox "Keep these recipes' lines out of shared test data" sets `exclude_from_fixtures` on every recipe in the batch. It is off by default. See [corrections.md](corrections.md#the-privacy-checkbox).

### Limits

| What                              | Limit                                                                     |
| --------------------------------- | ------------------------------------------------------------------------- |
| File size                         | 500 MB                                                                    |
| Recipes in a file                 | 5,000                                                                     |
| Entries in the zip directory      | 10,000 (a directory over 16 MB is refused)                                |
| One entry, as stored              | 25 MB                                                                     |
| One entry's JSON, once unpacked   | 25 MB                                                                     |
| All JSON together                 | 1 GB. Past this the import stops and reports it                           |
| Unpacked size against packed size | At most 100 times, checked once an entry's output is over 1 MB            |
| JSON nesting                      | 50 levels                                                                 |
| Title, source name                | 200 characters                                                            |
| Source web address                | 2,000 characters                                                          |
| Ingredient line                   | 300 characters. At most 100 lines, and 20,000 characters in all           |
| Step                              | 2,000 characters. At most 100 steps, and 20,000 characters in all         |
| Notes                             | 10,000 characters                                                         |
| Text read from one field          | 60,000 characters at most, before it is cleaned. The mapper cuts the rest |

When a limit cuts or drops something, the mapper adds a warning. The text limits are the same as for [web page import](#limits), and they fit the editor's own limits. So a recipe is never refused for length after it is mapped.

### Safety rules

A Paprika file is untrusted, like a fetched web page. Imported text is data, not instructions.

- The file is read in the browser, one entry at a time. A size cap applies at each step. The cap is checked on the bytes as they come out, so a hostile file cannot unpack more than the cap before it is stopped.
- Unpacking stops on a bad ratio (a zip bomb), too much data in total, or JSON nested too deep.
- The zip reader refuses a directory that is damaged, uses zip64, is encrypted, or lists entries whose data overlap. Entry names are never used as file names.
- JSON is read with `JSON.parse`. Only twelve named properties of an object are read (eleven text fields and `categories`, a list in which only text entries are kept), and only if the object has them itself. A key such as `__proto__` has no effect. A value of the wrong type is treated as missing.
- Text becomes plain text. Tags are removed. Character references are decoded once. Control, zero-width, direction-changing, and tag characters are removed. Text is made NFC.
- A source address is kept only when it is an `http` or `https` address. A user name and password in it are removed.
- The server does not trust the browser. It checks every batch with `zod`. It refuses unknown keys, so a photo cannot be sent. It limits every field. It maps every recipe again with the same core function, and then it applies the editor's own form rules. Only then does it save.
- Only signed-in admins and editors can send a batch. Row-level security still guards the data.
- Anything that reads a recipe later must treat its text as data, never as instructions. This includes an AI assistant.

### Sources

Checked on 2026-11-15. Where sources differ, the more direct one is named first.

- Paprika Windows guide, "Export Recipes" and "Sharing a Single Recipe as a File": two export formats, HTML and "Paprika Recipe Format (.paprikarecipes)". A single recipe is emailed as a `.paprikarecipes` attachment. https://www.paprikaapp.com/help/v3/windows/ (official).
- AnyList help, "Paprika import": iOS and Android export steps, and that the file ends in `.paprikarecipes`. https://help.anylist.com/articles/paprika-import/
- Tandoor docs, "Import and export": a `.paprikarecipes` file is "basically just a zip with gzipped contents". https://docs.tandoor.dev/features/import_export
- `libpaprika` source (Rust): a zip whose entries are named `<name>.paprikarecipe`, each read as gzip, then JSON. It lists the fields, including `photo_data`. It writes entries as stored. https://docs.rs/libpaprika/0.4.0/src/libpaprika/recipe.rs.html and https://docs.rs/libpaprika/0.4.0/src/libpaprika/recipe_set.rs.html
- `paprika-exporter`: a `.paprikarecipe` is "just gzipped JSON text". https://github.com/bojanrajkovic/paprika-exporter
- A community write-up of Paprika's sync API: the recipe JSON is gzip-encoded, with the same field names. https://gist.github.com/mattdsteele/7386ec363badfdeaad05a418b9a1f30a

The official Paprika pages for macOS and iOS show only headings for the export steps in the pages we could read. The format is not documented officially in detail, so it rests on the open-source readers above. They agree with each other.

## Import from Instagram

Issues: #246, #251. The code is in `apps/web/app/(app)/import/` (`instagram-*`), `apps/web/lib/instagram/`, and `packages/core/src/recipe-import/instagram-*.ts`.

Admins and editors can bring the recipes in one Instagram Saved collection into Beryl. It runs in the background, and a stopped run can be carried on without the file (see [Background imports](import-log.md#background-imports)). A Saved collection is private to the account. It has no public link, and a server cannot sign in to Instagram (that breaks Instagram's terms and is blocked). So the import starts from the person's own data export. No AI is used.

### How to import

1. In Instagram, open Accounts Center, then Your information and permissions, then Export your information. Choose Create export, then Export to device.
2. Choose Customise information and pick Saved only. Set the date range to All time and the format to JSON. Media quality does not matter: we never read photos.
3. Instagram emails when the export is ready. Download the `.zip`. It stays available for a few days.
4. Open the Import tab and find "From Instagram". Choose the `.zip`, or the `saved_collections.json` file from inside it. Type the collection name as it shows in Instagram. Case does not matter. When no collection has that name, the page says "No saved collection named ..." and lists the names found in the file.
5. Press "Import posts". The page reads the posts one at a time, in short calls of about 45 seconds each, and carries on by itself until the collection is done. It shows "Read N of M". A long collection takes a few minutes. You can use other pages meanwhile. Keep the app open.
6. The report counts the recipes: "New", "Replaced from Instagram", "Kept, because you edited them", and "Already up to date". Under the counts are lists: new (each links to its recipe), no recipe found, saved but not read again, and failed (with a reason). If the collection listed edited recipes, a review step comes first. See [Saved posts are replaced](#saved-posts-are-replaced).
7. If the collection has more posts, the report says where it stopped, and "Start from post" is filled in. Press "Carry on": the stored post addresses are used, so the file is not needed.

If no collection has that name, the page lists the collection names in the file. Without JavaScript the section only says that it needs JavaScript.

### Saved posts are replaced

Issue: #358, part of #334. A post that is already saved is no longer skipped. It is read again, so that fixes to the import (reader, parser, catalog, pictures) reach recipes imported earlier. The rules are the same as Paprika's, from [Re-importing replaces](#re-importing-replaces), and the code is shared (`isEdited`, `needsAsk`, `mergeForReplace`, `replaceRecipe`).

- **Which recipe.** The saved recipe whose source address is the post link (either the `/p/` or the `/reel/` form), or, for a caption that links to a blog page, the recipe saved from that page. If more than one saved recipe matches, nothing is changed and the report says how many were skipped.
- **Not edited:** replaced. The recipe id, notes, plan entries, cooked log, status, share links, tags and courses stay. A picture is added only when the recipe has none and a linked page shows one.
- **Edited** (`needsAsk`): left as it is and listed in the review step, "Recipes you have edited". Each has "Replace" or "Keep mine", and the default is "Keep mine". "Replace all" and "Keep all" set every row. The last button says how many will be replaced. The chosen posts are then read again and sent with `replaceEdited` set. The server never replaces an edited recipe without it. "Keep mine" changes nothing, so the next import of the collection asks again.
- **Not written when equal.** The server compares the merged values and the re-read lines with what is stored. When they are equal it writes nothing, so the second run of a collection changes nothing and the recipe counts as "Already up to date".
- **A saved post that cannot be read** (a sign-in wall, a timeout, no recipe in the caption any more) leaves the recipe as it was. It is listed under "Saved, but not read again" and makes no To fix item.
- **Reading cost.** Every post in the run is fetched, saved or not, so the 50 posts a run, the pause, and the time budget apply to all of them.

### The export format

Checked on 2026-11-18 against open-source readers of the export (see [Sources](#sources-1)). Instagram does not document the format.

- The collections file is `your_instagram_activity/saved/saved_collections.json` in current exports, and `saved/saved_collections.json` in older ones. We look for the file name anywhere in the zip.
- It holds `{"saved_saved_collections": [row, ...]}`. Each row has `title` and `string_map_data`, an object of labelled entries. Each entry has some of `value`, `href`, and `timestamp`.
- Rows are in order. A header row has no `href`. It names a collection in its `Name` entry (`name` in older exports), with `Creation Time` and `Update Time`. The rows after it, up to the next header, are that collection's posts. A post row has an entry with the post's `href` (labelled `Name`, or `shared by` in older exports) and an `Added Time`.
- Labels are in the export's language, so a header is told from a post by whether it has an `href`.
- **New shape (seen 2026-11-22, issue #337).** The file is a top-level array, one entry per collection: `{"timestamp", "media", "label_values"}`. `label_values` holds `{label, value}` entries (`Name` is the collection name, then `Type`, `Privacy`, and `Update time` as `timestamp_value`) and one `{title, dict}` entry. Its `dict` nests the posts, a few levels down, and each post has a `URL` entry with `value` and `href` set to the post link. We read the collection name from the `Name` entry (else the first entry with text), then take every `href` and `value` string inside the `dict` nesting (to 12 levels) that is an Instagram post link. An array with no `label_values` is not an export. The reader picks the shape by whether the file is an array or an object.
- `saved_posts.json` (`{"saved_saved_media": [...]}`) lists every saved post with no collection. It cannot narrow the import to one collection, so the page asks for the collections file instead.
- Only `/p/<code>/` and `/reel/<code>/` links on `instagram.com` are kept, written as `https://www.instagram.com/p/<code>/`. Other links in the file are ignored. A post saved twice is read once.

### Reading a post

Each post page is fetched through the [URL import's guarded fetch](#safety-guards): https only, public addresses only, 8 seconds, 2 MB, at most 3 redirects, no cookies, and the plain Beryl user agent. Posts are fetched one at a time with a one second pause, at most 50 in one call. A call also stops starting new fetches after 45 seconds and says where to carry on (`nextStart`). The browser calls again from there with the same run id until every post is reached, and merges the reports. A call that fails (a dropped connection) is tried once more after two seconds. If it fails again, the page keeps what came across and fills in the start field with the post to carry on from. The Import page sets `maxDuration = 300`, which is more than a call needs.

The caption comes from the page's meta tags: `og:description`, else `description`, else `og:title`. Instagram writes them as `<n> likes, <n> comments - <user> on <date>: "<caption>".` and `<name> on Instagram: "<caption>"`. We take the text inside the quotes, and the user name for the source name ("@user on Instagram"). The rest of the page is dropped.

**Caption readability check, 2026-11-18.** From this project's cloud workspace (not from Vercel), we fetched four public posts from two recipe creators with a plain server request, no sign-in:

- With a plain or tool user agent (`curl`, `node`, and the Beryl user agent), Instagram sent the full page with the meta tags. The caption was whole in `og:description` and `description`: the longest was about 1,400 characters, and it ended with the caption's last hashtags and closing quote. `og:title` held the same caption.
- With a desktop browser user agent, Instagram sent a script-only page with no caption in the meta tags.
- Some requests got a `302` redirect to the sign-in page instead, with the same user agent that worked a moment later. It did not follow a clear rule. Such a post fails with "Instagram asked for a sign-in" and goes to To fix. Run the import again later for it.
- A Vercel function runs from a data centre address, which Instagram may treat differently. **Not confirmed** from a Vercel preview. The owner's first real run is the check.

We do not send a browser user agent, sign in, or use any scraping service.

### Finding a recipe in a caption

The rule is in `packages/core/src/recipe-import/instagram-caption.ts`.

1. The caption is made plain text: tags stripped, hidden characters removed, lines cleaned. Bullets and emoji at the start of a line are removed (`✅`, `💚`, `-`, `\-`, `*`, `•`, `–`), as are markdown escapes (`\1.`) and bold marks. Unicode bold and italic letters become plain letters. A bracket in front of a line (`[save/share!] ...`) is dropped when it reads as a prompt. Lines that are only hashtags, mentions, or links are dropped.
2. A line reads as an ingredient when the ingredient parser finds an amount and an item, the item has no stray number or leftover words, and the line is at most 150 characters. "2 cups flour" reads as one. "Salt and pepper" and "Bake for 20 minutes" do not.
3. With an ingredients heading ("Ingredients", "What you'll need", "Here's everything you need", "Grab the list of ingredients", "Shopping list", "Zutaten", "Das brauchst du", "Ingrédients", "Ingredientes"), the list is the lines under it, up to a "Method", "Directions", "Instructions", "Steps", or "How to make" heading, or a numbered step. It is a recipe when two or more of those lines read as ingredients, or one does and at least two short lines with no amount ("Salt", "Smoked paprika") sit beside it. Lines with no amount inside the list are kept.
4. With no heading, it is a recipe when three or more lines in a row read as ingredients. A section line such as "For the sauce:" or a short line with no amount ("Salt") may sit inside the run.
5. The steps are the lines after the list. A leading step number is removed, as in the editor.
6. The title is the post's own title when the source has one. An export has none, so a small scored picker reads the lines before the list (the first eight, and the line just before the list). It removes hashtags, mentions, emoji, arrows, brackets, "recipe below" phrases, and a nutrition tail ("402 Calories 40g Protein"). It skips a series label ("Episode 7"), a hook, a question, and a call to action ("Comment recipe", "be sure to follow"). A question such as "Would you try these lasagna potato boats?" gives "Lasagna potato boats". The text after `|` wins, and so does the text after a dash or `~` when the part before is a series label or hook. A short ALL-CAPS line just before the list wins, in title case. Earlier lines score higher. When no line is usable, the first line is used, cut at its first sentence when it is long. With no line at all it is "Recipe from Instagram". At most 80 characters.
7. A caption with no list that offers the recipe by comment, reply, or DM ("Comment recipe and I will DM it") reads as failed with the reason `recipe-by-message`. The other captions that mention a recipe keep `recipe-not-parsed`.

A caption with a recipe is saved with `save_recipe`, the same save path as URL import and Paprika: status To try, not yet reviewed, source address the post link. Ingredient lines are parsed and matched to the catalog as usual, so a doubtful line shows in To fix.

### The report

| List            | When                                                                                                                                                                                 | To fix |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ |
| Imported        | The caption has a recipe and it saved, or its one linked page had a recipe and it saved (shown as "imported from a linked page").                                                    | No     |
| No recipe found | The caption has no ingredient list and does not mention a recipe, or it offers the recipe by comment or message only ("The post offers the recipe by message only."). Not a failure. | No     |
| Failed          | The page could not be read (an error, a timeout, a sign-in page, no caption), or the caption mentions a recipe ("recipe", "ingredients", "method", "link in bio") but has no list.   | Yes    |

A failure records one `import_failed` item with the post link, a reason code, and `source: "instagram"`. It also holds the post's caption in `detail.caption`, when the page gave one: cut to 5,000 characters, hidden characters removed, and shown only as plain text under "Caption from the post" on the To fix card, so a person can see why the post failed. A post that failed in an earlier run gets its caption added to its open item the next time it is read. As in URL import (#137), a link that already has an open item gets no second one.

A post whose link matches a saved recipe's source address, in either the `/p/` or `/reel/` form, is skipped and counted as "already in the book".

### A caption that links to a blog

Issue: #251. When a caption mentions a recipe but has no ingredient list, `findCaptionLinks` (in `instagram-caption.ts`) lists its http(s) links that are not Instagram links (`instagram.com`, its sub-domains, and `instagr.am`), each once, with trailing punctuation removed.

- **Exactly one link:** the page is imported with the URL import (`importRecipe`: same address checks, name checks, redirect and size limits, 8 s). The recipe keeps the blog as its source address and source name, and its notes say "Saved from Instagram: <post link>". Status To try, not yet reviewed. A page already saved (by URL import or an earlier run) is skipped and counted as "already in the book". Such a post is fetched again on a later run, then skipped.
- **No link** ("link in bio", or an Instagram link only): the post fails with a message that says to import the blog link by hand with "Add from a link".
- **Several links:** the post fails with the same advice, as we cannot tell which holds the recipe.
- **The linked page fails or has no recipe:** the post fails, with a reason code (`linked-page-failed`, `linked-page-no-recipe`). The To fix item holds the post link and the code only.

A caption with no mention of a recipe does not follow its links, even when it has one: it stays "No recipe found". A caption with its own ingredient list is read as before, and its links are ignored.

**Open check (owner):** run one real collection from production and report how many posts hit the sign-in wall. If many do, file the share sheet or Claude in Chrome fallback.

### Limits

| What                              | Limit                                                                  |
| --------------------------------- | ---------------------------------------------------------------------- |
| Export file                       | Just under 4 GB. Read in slices; only the collections file is unpacked |
| Entries in the zip directory      | 65,534 (a directory over 16 MB is refused). Zip64 is refused           |
| Collections file                  | 20 MB packed and 20 MB unpacked                                        |
| Unpacked size against packed size | At most 200 times, checked once the output is over 1 MB                |
| JSON nesting                      | 50 levels                                                              |
| Rows read from the file           | 50,000. Collections kept: 500. Name: 100 characters                    |
| Links sent to the server          | 5,000 in one request                                                   |
| Posts fetched in one call         | 50, one at a time, one second apart, and none started after 45 seconds |
| Caption                           | 5,000 characters. Ingredient and step limits as for URL import         |

### Safety rules

- The export is read in the browser. Only the post links of the chosen collection go to the server, so the request is small and no server action body limit needs raising. The file itself never leaves the device. The links are kept on the run until it finishes (see [Background imports](import-log.md#background-imports)).
- The zip reader is the one Paprika import uses. It has no dependency. It refuses a damaged, encrypted, or zip64 directory and overlapping entries, and it stops unpacking as soon as the output passes the size or ratio cap. Entry names are never used as file names.
- The server does not trust the links. Each must be an `instagram.com` `/p/` or `/reel/` link, and it is rewritten to the fixed form before it is fetched. Any other link refuses the whole request.
- The fetch is the URL import's, with its SSRF guard (see [Safety guards](#safety-guards)).
- A caption is untrusted text written by a stranger. It becomes plain text with the same cleaning as a web page, and only the title, ingredients, and steps read from it are kept. Anything that reads a recipe later must treat its text as data, never as instructions. This includes an AI assistant.
- Only signed-in admins and editors can run it. Row-level security still guards the data.

### Sources

Checked on 2026-11-18. Instagram does not publish the format, so it rests on open-source readers that agree with each other.

- `0dot77/media-tech-collection`, `src/lib/parsers/ig-collections.ts`: `saved_saved_collections` is positional. A header row has no `href`, and member rows follow it. https://github.com/0dot77/media-tech-collection
- `open-data-labs/userdata-extractor`, `savedCollectionsJson.ts`: the file is `saved_collections.json`, with lowercase `name` and `shared by` labels in older exports. https://github.com/open-data-labs/userdata-extractor
- `onfabric/context-use`, `providers/instagram/saved/schemas.py`: `saved_saved_media` rows with a `Saved on` entry, and `saved_saved_collections` rows with labelled entries of `value`, `href`, and `timestamp`. https://github.com/onfabric/context-use
- `dotWee/py-ig2raindrop-cli`: reads both `saved_saved_media` and `saved_saved_collections`. https://github.com/dotWee/py-ig2raindrop-cli
- ContextBolt, "Instagram saved posts": the export steps (Accounts Center, Export your information, JSON) and a `saved_saved_media` example. https://contextbolt.com/blog/instagram-saved-posts/

## Not done yet

- Import from pages with no schema.org data, and from apps other than Paprika and Instagram
- Paprika nutrition. See [Not read](#what-is-not-read).
- A way to change or remove a recipe's picture. Delete the recipe to remove it.
- A "fetch picture" run for recipes saved before #325.
- Scaling servings
- A "No course yet" item in To fix for recipes with no course (#306 decided it; the scope did not build it)
- A cook view
- A search index. Search uses `ilike` on `search_text`, which scans every recipe and its lines (#73). That is fine for a household collection. Add a trigram index if the list grows large.
