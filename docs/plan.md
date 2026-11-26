# Meal plan

This page explains the meal plan: the week view, how meals are added, swapped, and removed, and how the data is stored.

Issues: #23, #25, #307, #338, #341, #349, #350. The code is in `apps/web/app/(app)/plan/`, `apps/web/lib/plan/`, and `packages/core/src/plan/`. The table is in `supabase/migrations/20261118120000_meal_plan.sql`. Sides and desserts (#307) are in `supabase/migrations/20261122190000_plan_meals.sql`.

## Who can use it

Admins and editors can see and change the plan. Non-members cannot. The database enforces this with row-level security, the same as the recipe tables. See [auth.md](auth.md). The pages only decide what to show.

## Pages

| Page        | What it does                                                                                                                                                                                                                                                          |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/plan`     | The week. Seven day cards, each with its meals and an "Add a meal" button. Previous week and Next week move by seven days. `?week=YYYY-MM-DD` shows the week that holds that date.                                                                                    |
| `/plan/add` | The recipe picker. `?on=YYYY-MM-DD` adds a meal to that day. `?on=…&swap=<entry id>` swaps one planned meal. `?on=…&meal=<entry id>&kind=side` (or `dessert`) adds a side or dessert to that meal. Search narrows the list, which holds recipes that are not retired. |

Each meal links to its recipe. "Cooked" marks it cooked; see [cooked-log.md](cooked-log.md). "Swap" opens the picker for that meal only: the day and kind stay the same, and nothing else in the plan changes. "Remove" takes the meal off with no confirmation, because putting it back is one tap and nothing else is lost.

## Meals, sides, and dessert

A planned meal is one main, with any number of sides and desserts under it (#307). The week shows the main, then its extras indented below with a Side or Dessert label. Each meal not yet cooked has "Add a side" and "Add dessert". An extra has its own "Remove". "Remove" on a main removes the extras with it. A cooked meal has no Remove: undo cooked first. Extras are listed sides first, then desserts, then others, each by title. Swap is for the main only.

- **Picker order.** "Add a meal" lists recipes with the course `main` first, then recipes with no course, then the rest. "Add a side" and "Add dessert" do the same with `side` and `dessert`. Nothing is hidden, on purpose: recipes with another course, and recipes with no course, still show, last, because imported recipes often have no course or a wrong one. A search finds every recipe that is not retired. Recipes already in the meal are not offered again. A recipe of another course is never suggested.
- **Cooked.** "Cooked" on a main marks its extras cooked too, in one write, so all of them are cooked or none are. "Undo cooked" on the main undoes them together. A cooked meal takes no more extras. The extras do not have their own Cooked button. Each extra is a cooked row of its own, so its recipe counts in cook stats. See [cooked-log.md](cooked-log.md).
- **Plan versus actual.** A meal counts once, by its main.

After an add or a swap, the app goes back to the week, scrolled to the day.

## Meal kinds

Adding a meal asks for its kind: Weeknight meal (the default), Prep session, or Leftovers. The kind is the `slot` column and a label on the planned meal. Each kind in the picker is a link (`?on=…&slot=…`), so the list can follow it and it works without JavaScript. The search text is kept. Only Leftovers changes the list (below). Nothing else in the code treats the kinds differently:

- **Plan versus actual.** Every main counts once as a planned meal, whatever its kind (`planVersusActual`). "Cooked" on it counts it as cooked, the same as any other meal.
- **Suggestions.** The ranking reads `recipe_cook_stats`, which counts every cooked row. A cooked prep session or leftover is a cook of its recipe, so that recipe moves down the suggestions for the recency window. The ranking never looks at the kind.
- **Link to a dinner.** There is none. A leftover has no link to the dinner it came from, and a prep session has none to the meals made from it. They are separate planned meals. Cooking, swapping, or removing one does not change the other. The only check is that one recipe cannot be in the same kind on the same day twice.

The picker says this on screen. Each of Prep session and Leftovers has one plain line and an "i" button (`InfoHelp`, a `details` that opens in place) with the longer text. The words are in `apps/web/lib/plan/help.ts`, and a test checks that they say how the kind counts and that it is not linked. The leftovers sheet has one voiced line, "Waste not, want not." Weeknight meal has no button. A swap does not ask for the kind.

- **Leftovers offer only food that will exist (#350).** With Leftovers chosen on an add, the list holds only: planned meals that are not leftovers on earlier days of the same plan week (mains, sides, and desserts), and meals cooked in the seven days before the leftover day. Newest first, each recipe once, never a retired recipe. There is no Suggestions section. A search narrows that set. If the set is empty, a plain line says so, and "Show all recipes" (`&all=1`) lists every recipe as for any kind. A swap, a side or dessert, and logging a cooked meal are not changed. The pure choice is `leftoverRecipeIds` in `apps/web/lib/plan/select.ts`.

## Picker sections

With no search, the picker shows two sections, each with its own `h2` and the normal section spacing: "Suggestions", then "All recipes". A suggested recipe is left out of "All recipes", so no recipe shows twice. A search shows only "Search results". If every recipe is already a suggestion, there is no "All recipes" section.

## The week

A plan week starts on the household's planning day (Settings, Household). With no planning day, it runs Monday to Sunday. This is the same week the temporary notes use (`weekEndsOnFor` in `packages/core/src/preferences/note-expiry.ts`). "Today" is the household date from `household_today()`, so the week turns over at midnight in the household time zone. The date maths is pure code in `packages/core/src/plan/week.ts`.

**Add the week to groceries.** A primary button under the week range opens the grocery review (`/groceries/review?recipes=...`) with the recipes of the week's meals: each main and its extras, in plan order. A meal already marked cooked is left out, and a recipe that shows twice counts once. The review takes at most `SEND_RECIPES_LIMIT` recipes. With more, the first ones go and a small note says so. A week with nothing to add has no button. The pure part is `weekRecipes` in `apps/web/lib/plan/week-groceries.ts`.

An address with a bad date, or a date outside 2000 to 2199, shows the current week.

## Suggestions

With no search text, the picker shows a "Suggestions" section above the full list, for add, swap, and logging an unplanned meal. It holds the household's option count of recipes (3 to 5), ranked by `rankOptions` in `packages/core/src/plan/options.ts`:

1. Recipes not cooked within the recency window come first. A recipe never cooked counts as not recent, and leads.
2. Then the one cooked longest ago. Ties go to the recipe cooked fewer times, then to a shuffle seeded by the date (an FNV-1a hash with a final mix of the recipe id and the household date). The same data on the same day gives the same list, and a new day gives a different order among equals.
3. Recipes cooked within the window come last. They fill the list only when too few others exist.

The option count and recency window are on Settings, Household (see [preferences.md](preferences.md)). The cook dates come from the `recipe_cook_stats` view ([cooked-log.md](cooked-log.md)). Retired recipes are never offered, and a swap does not offer the recipe it replaces.

Suggestions rotate (#349). Every recipe already planned in the shown week, on any day, in any kind, is left out of the suggestions before ranking. So after a suggested recipe goes on the plan, the next ranked recipe takes its place, and the picker for another day shows a full list of different recipes. Fewer show only when fewer recipes exist. The full list is not changed: it still offers a recipe that is planned. The pure choice is `chooseSuggestions` in `apps/web/lib/plan/select.ts`.

A search hides the section. The list below it is unchanged.

## Data

`plan_entries` holds one row per planned recipe: a main, or a side or dessert of a main.

| Column                      | Notes                                                                                                          |
| --------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `planned_on`                | The household calendar date. 2000-01-01 to 2199-12-31.                                                         |
| `slot`                      | `plan_slot`: `weeknight_meal` (the default), `prep_session`, or `leftovers`.                                   |
| `recipe_id`                 | The recipe. Deleting the recipe removes it from the plan (`on delete cascade`).                                |
| `meal_id`                   | Null for a main. For an extra, the plan entry of its main (`on delete cascade`). Set on insert, never changed. |
| `is_extra`, `main_is_extra` | Generated from `meal_id`. They exist so one foreign key can hold the rules below.                              |

- A day can hold several meals, such as a prep session and a weeknight meal.
- The same recipe cannot be in the same slot on the same day twice (`plan_entries_day_slot_recipe_key`). That index also serves the week query.
- **Why columns, not a table.** Extras need the same day, slot, recipe, cooked link, and policies as a main, so they are rows of the same table. One composite foreign key, `(meal_id, main_is_extra, planned_on, slot)` to `(id, is_extra, planned_on, slot)`, makes the database enforce three rules: extras are deleted with their main; an extra hangs from a main, never from another extra, and a main with extras cannot become an extra; an extra shares its main's day and slot, so a main with extras cannot move to another day. Rows from before this change have a null `meal_id`, so they are mains.
- Only `planned_on`, `slot`, `recipe_id`, and (on insert) `meal_id` are writable.
- Planned is not cooked. Nothing here records that a meal was eaten. That is the cooked log: see [cooked-log.md](cooked-log.md).

## Not done yet

- Linking leftovers to the prep session or dinner they come from is its own issue (split from #23 in review). Until then the picker says there is no link (see Meal kinds).
- Marking favourites automatically from cook frequency is a follow-up issue (split from #25 in review).
- The connector's planning context (#26) must return meals with their extras.
