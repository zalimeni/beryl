# Meal plan

This page explains the meal plan: the week view, how meals are added, swapped, and removed, and how the data is stored.

Issues: #23, #25, #307, #338, #341, #349, #350, #351, #381, #445, #446, #448, #450. The code is in `apps/web/app/(app)/plan/`, `apps/web/lib/plan/`, and `packages/core/src/plan/`. The table is in `supabase/migrations/20261118120000_meal_plan.sql`. Sides and desserts (#307) are in `supabase/migrations/20261122190000_plan_meals.sql`. Notes and the Frozen kind (#351) are in `supabase/migrations/20261125190000_plan_notes_frozen.sql`. The batch (#381) is in `supabase/migrations/20261126080000_plan_batch.sql`.

## Who can use it

Admins and editors can see and change the plan. Non-members cannot. The database enforces this with row-level security, the same as the recipe tables. See [auth.md](auth.md). The pages only decide what to show.

## Pages

| Page        | What it does                                                                                                                                                                                                                                                          |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/plan`     | The week. A day card for each day not folded away (see The week opens at today), each with its meals and an "Add a meal" button. Previous week and Next week move by seven days. `?week=YYYY-MM-DD` shows the week that holds that date.                              |
| `/plan/add` | The recipe picker. `?on=YYYY-MM-DD` adds a meal to that day. `?on=…&swap=<entry id>` swaps one planned meal. `?on=…&meal=<entry id>&kind=side` (or `dessert`) adds a side or dessert to that meal. Search narrows the list, which holds recipes that are not retired. |

Each meal links to its recipe. "Cooked" marks it cooked; see [cooked-log.md](cooked-log.md). "Swap" opens the picker for that meal only: the day and kind stay the same, and nothing else in the plan changes. "Remove" takes the meal off with no confirmation, because putting it back is one tap and nothing else is lost.

## The meal card (#444)

Each card shows at most: the title, its kind, one main button, the batch chips, and a ⋯ button.

- **One main button.** It is full width and the same size on every card. A recipe or Frozen meal that is not cooked has "Cooked". Leftovers have none for now (an "Ate it" button is its own issue). A day off, eating out, and other notes have none. No card has a main button on a day after today (`when` is `future` in `PlannedMeal`); a past day keeps "Cooked" and the "Not cooked" label.
- **The ⋯ menu.** A 44px button, labelled "More for <meal>", on every card. It is a `details` disclosure (`MealMenu`), so it works with a keyboard and a screen reader, and Escape closes it. It holds Swap, Add a side, Add dessert, "Remove <side>" for each side or dessert, and Remove. A cooked meal's menu holds "Undo cooked". A note's menu holds Remove. The server actions are unchanged.
- **Batch chips.** The chips are ×½, ×1, ×2, ×3, ×4 on their own row under the main button, with the current one pressed. A tap saves (`setBatchAction`); there is no Set batch button. They look like the recipe page chips but are their own component, because the recipe page chips (`recipes/[id]/batch.tsx`) only hold a choice in page state. A meal that cannot have a batch shows a ×2 label instead when its batch is not 1.
- **Leftovers name their source.** When the same recipe is planned earlier in the shown week as something that is not Leftovers, the card says "Leftovers of <recipe> (<day>)", a link to that day (`leftoversSource` in `apps/web/lib/plan/leftovers-source.ts`). It is a guess, not a stored link (see Meal kinds). With no earlier meal in the week, the card says only its kind.
- **Add a meal and Log a cooked meal** belong to the day, not the card, and stay under the day's meals.

## Swapping a meal (#448)

"Swap" opens the picker for that meal only. The day and kind stay the same.

- **The batch.** The new recipe gets a starting batch from `swapBatch` in `packages/core/src/plan/swap-batch.ts`. When both recipes have servings, it is the smallest batch (½, 1, 2, 3, 4) that makes at least as many servings as before: old batch × old servings ÷ new servings, rounded up, capped at ×4. Otherwise the batch stays as it was. A meal with no batch (Frozen, Leftovers, cooked) is not changed. Sides and dessert take the new batch with their main.
- **Leftovers that use the meal.** There is no stored link (see Meal kinds), so the swap finds them with the same rule the week card uses for "Leftovers of …" (`leftoversSource`): Leftovers entries of the same recipe on a later day whose latest earlier meal of that recipe that is not Leftovers is the swapped one (`leftoversOf` in `apps/web/lib/plan/swap-leftovers.ts`). It reads the swapped meal's plan week and the next plan week, which is as far as "Plan them" offers a day. If another meal of the recipe stays on the same day, nothing depends on the swap.
- **The step.** When such leftovers exist, each recipe in the swap picker links to a step before anything is saved (`/plan/add?on=…&swap=…&to=<recipe>`). It lists the days, shows **Keep leftovers** (ticked), and shows the batch chips (the same ones as the plan card, but a tap here only chooses). Under the chips a plain line says the leftovers days depend on the batch. **Swap** saves everything; Cancel goes back to the week. Ticked, the leftovers entries follow the new recipe. Unticked, they are removed, with any sides and dessert on them. The tick and the swap are separate: the person can swap either way.
- **No leftovers.** The swap is as before, with the batch from the rule above. There is no extra step.
- **One save, no transaction.** `swapPlanEntry` (`apps/web/lib/plan/swap.ts`) works out the leftovers again on the server, and refuses a swap unless the leftovers are the ones the step showed (their ids are sent back and only compared, never used for a write). If they changed, or the step was skipped, the person is sent back to the step with a plain note. A swap to the recipe the meal already has is refused. It swaps the meal and its batch in one update, then updates the extras and the leftovers. A client cannot run these in one transaction and there is no migration, so if a later write fails the meal is put back and the person sees one error saying the swap was not saved. If putting it back fails too, the error says the meal was swapped and to check the week.

## Yesterday's unmarked meal (#446)

Meals often go unmarked, and once the day turns they fold into "Earlier this week". So today's card asks about yesterday.

- **When it shows.** One small row at the top of today's card (the card of the household date, `week.today`) for each meal planned yesterday that has no cooked row: a recipe main that is a Weeknight meal, a Prep session, or Frozen with a recipe (`yesterdayUnmarked` in `apps/web/lib/plan/yesterday.ts`, on top of `isCountedMeal`). Leftovers, notes (Day off, free text), sides and desserts never ask. When today is the first day of the plan week, yesterday is read from the week before on its own.
- **The row.** `Yesterday: <recipe>` with **Cooked** and **Didn't**, both 44px (`YesterdayRow`). The labels are plain.
- **Cooked.** The same action as the card button (`markCookedAction`), so the same cooked row is written, with its sides and dessert, dated yesterday (a meal marked on or after its day is recorded on its planned day). The row goes because the meal is now cooked. The leftovers prompt follows as it does for the card button.
- **Didn't.** Records nothing. There is no cooked row and no change to the plan. The row hides, and the device remembers it: the meal's plan entry id goes into `localStorage` under `beryl:plan-didnt` (a list of the newest 30 ids; a blocked store is ignored, and then the row stays until the meal is marked). It is not in `plan_entries`, so another device or browser asks again, and the meal still counts as not marked in "Earlier this week" and plan versus actual. No migration.

## Meals, sides, and dessert

A planned meal is one main, with any number of sides and desserts under it (#307). The week shows the main, then its extras indented below with a Side or Dessert label. Each meal not yet cooked has "Add a side" and "Add dessert" in its ⋯ menu, which also has a "Remove" for each extra. "Remove" on a main removes the extras with it. A cooked meal has no Remove: undo cooked first. Extras are listed sides first, then desserts, then others, each by title. Swap is for the main only.

- **Picker order.** "Add a meal" lists recipes with the course `main` first, then recipes with no course, then the rest. "Add a side" and "Add dessert" do the same with `side` and `dessert`. Nothing is hidden, on purpose: recipes with another course, and recipes with no course, still show, last, because imported recipes often have no course or a wrong one. A search finds every recipe that is not retired. Recipes already in the meal are not offered again. A recipe of another course is never suggested. The one exception is the mains-first list below.
- **Mains first (#450).** For a Weeknight meal or a Prep session, with no search, the list and the suggestions hold only recipes with the course `main` (`mainsOnly` and `onlyMains` in `apps/web/lib/plan/picker-rows.ts`), so the first screen of a phone is dinner and not desserts or dressings. A plain line, "Showing mains. Show all courses", links to the same list with every course in the order above (`&courses=all`; the link is `kindHref`, and "Show mains only" goes back). A search, a swap, a side or dessert, logging a cooked meal, Leftovers, and Frozen are not filtered. A recipe with no course is behind "Show all courses" in this list, and a book with no mains says so and offers the link.
- **Each row.** Every recipe in the picker shows one muted line under its title: its courses and its total time (active plus unattended), such as "Main · 45 min" (`pickDetail`). A recipe with no course says "No course", and with no time known the line has only the course.
- **The kind chips.** The chosen kind is a filled chip with `aria-current="true"`, a 44px tap target like the others. Each kind is still a link.
- **Cooked.** "Cooked" on a main marks its extras cooked too, in one write, so all of them are cooked or none are. "Undo cooked" on the main undoes them together. A cooked meal takes no more extras. The extras do not have their own Cooked button. Each extra is a cooked row of its own, so its recipe counts in cook stats. See [cooked-log.md](cooked-log.md).
- **Plan versus actual.** A meal counts once, by its main. A note and a Leftovers entry are left out.

After an add or a swap, the app goes back to the week, scrolled to the day.

## Meal kinds

Adding a meal asks for its kind: Weeknight meal (the default), Prep session, Leftovers, or Frozen. The kind is the `slot` column and a label on the planned meal. Each kind in the picker is a link (`?on=…&slot=…`), so the list can follow it and it works without JavaScript. The search text is kept. Only Leftovers changes the list (below). Leftovers is also never a cook (below). Nothing else in the code treats the kinds differently:

- **Plan versus actual.** Every recipe main counts once as a planned meal (`planVersusActual`), whatever its kind, except Leftovers and notes, which are neither planned nor missed cooking. "Cooked" on a counted meal counts it as cooked.
- **Leftovers are never a cook (#351).** A Leftovers entry, with a recipe or as text, has no Cooked button, `markPlannedCooked` refuses it, and it is left out of plan versus actual. Eating leftovers does not move the recipe down the suggestions. Swap and Remove (in the ⋯ menu) work as for any meal.
- **Suggestions.** The ranking reads `recipe_cook_stats`, which counts every cooked row. A cooked prep session, frozen meal, or weeknight meal is a cook of its recipe, so that recipe moves down the suggestions for the recency window. The ranking never looks at the kind. A Leftovers entry is never cooked, so it never adds a row.
- **Frozen (#351).** Something prepped or bought outside the planning cycle, such as a batch from the freezer. A Frozen meal with a recipe counts as a cook: one planned meal by its main, and "Cooked" on it is a cook of that recipe, so the recipe moves down the suggestions. A Frozen meal written as text (below) has no recipe, so it is not a cook and is left out of every count. The picker for Frozen offers any recipe that is not retired, with search, and has no Suggestions section, because the list is not about what to cook next. The plan, the picker, and the help text say this the same way as for Prep and Leftovers ("About frozen meals").
- **Link to a dinner.** There is none. A leftover has no link to the dinner it came from, and a prep session has none to the meals made from it. They are separate planned meals. Cooking, swapping, or removing one does not change the other. The only check is that one recipe cannot be in the same kind on the same day twice.

The picker says this on screen. Each of Prep session and Leftovers has one plain line and an "i" button (`InfoHelp`, a `details` that opens in place) with the longer text. The words are in `apps/web/lib/plan/help.ts`, and a test checks that they say how the kind counts and that it is not linked. The leftovers sheet has one voiced line, "Waste not, want not." Weeknight meal has no button. A swap does not ask for the kind.

- **Leftovers offer only food that will exist (#350).** With Leftovers chosen on an add, the list holds only: planned meals that are not leftovers on earlier days of the same plan week (mains, sides, and desserts), and meals cooked in the seven days before the leftover day. Newest first, each recipe once, never a retired recipe. There is no Suggestions section. A search narrows that set. If the set is empty, a plain line says so, and "Show all recipes" (`&all=1`) lists every recipe as for any kind. A swap, a side or dessert, and logging a cooked meal are not changed. The pure choice is `leftoverRecipeIds` in `apps/web/lib/plan/select.ts`.

## Notes: a day off or free text (#351)

A plan entry holds a recipe or a note, never both and never neither. A note is the household's own text, 1 to 120 characters, such as "Day off", "Order in pizza", or "Dinner at Allison's". It is saved in `plan_entries.note`, and `recipe_id` is null.

- **Where to add one.** In the picker, a Weeknight meal has a "Not cooking" section: a Day off button, and a text field with Add note. Leftovers has a text box at the bottom, after the list from #350, for leftovers of something not cooked at home, such as a restaurant meal. Frozen has the same text field above the list. A prep session needs a recipe, so it has none. A swap, a side, and logging a cooked meal have none.
- **On the plan.** A note shows as its text with a label: "Not cooking" for a weeknight note, otherwise its kind. It has no link, no Cooked, no Swap, and no sides or dessert, only Remove. A past note is never shown as "Not cooked".
- **Text only.** The note is rendered as text by React, never as HTML, and the picker field sends it as plain text. The app trims it, refuses a line break or control character, and the database refuses an empty note or one over 120 characters.
- **No near-same notes.** The text field suggests earlier notes while typing (a native `datalist`: distinct, newest first, Day off left to its button, up to 20). There is no table for this: the suggestions are read from `plan_entries.note`. On save, a note that equals an earlier one after trimming, collapsing spaces, and ignoring case is stored as the earlier note's exact text (an exact match first, then the newest). The pure helpers are `suggestNotes`, `canonicalNote`, and `noteKey` in `apps/web/lib/plan/notes.ts`.
- **Counts.** A note is neither planned nor missed cooking. The plan versus actual line counts only recipe mains (`isCountedMeal` in `apps/web/lib/plan/meals.ts`). No cooked row can point at a note (`markPlannedCooked` refuses), so a note never reaches `recipe_cook_stats` or the suggestions. Notes are not offered as leftovers either. A Leftovers entry is left out of the counts too (above). A Frozen recipe entry counts as a cook and a planned meal. Notes are listed after recipes within a kind on a day.
- **The connector.** `get_week_plan` lists a note as a planned meal with no recipe and no title. Showing the note text there is #26.

## Batch size

A planned meal has a batch (#381): how many times the recipe is made. The choices are ×½, ×1, ×2, ×3, and ×4, and the default is ×1. The batch multiplies the ingredient amounts that "Add the week to groceries" sends. It is stored in `plan_entries.batch` (numeric, `not null default 1`, a check for those five values).

- **Where to set it.** Each meal that can have one shows the batch chips under its main button (see The meal card). A tap saves. A swap works the batch out again (see Swapping a meal).
- **Sides and dessert follow.** Setting the batch on a main sets it on its sides and dessert in one write, and a side or dessert added later takes the main's batch. An extra has no control of its own.
- **Which meals have one.** A recipe main cooked as a Weeknight meal or a Prep session, not yet cooked. A note, Leftovers, and Frozen are always ×1, and the database refuses another value (`plan_entries_batch_only_cooked`). A cooked meal keeps the batch it had.
- **The week's groceries.** The button passes each recipe's batch in the address (`&batch=<id>:2`). A recipe planned more than once still counts once, at the largest of its batches.
- **What the week's groceries skip (#438).** A Frozen meal is already made, and a Leftovers meal comes from a meal already on the list, so neither is added, with its sides and dessert. A meal on a day before today, in the household time zone (`week.today`, the same day the plan page marks as Today), is skipped too: a past meal that was not cooked is not a reason to shop. A cooked meal is skipped as before. Notes have no recipe. Today and later days, and Prep sessions and Weeknight meals, still go with their batch. The rule is `needsShopping` in `apps/web/lib/plan/week-groceries.ts`.
- **No function changes.** No SQL function reads or writes `plan_entries`, so the migration adds only the column, its checks, and the column grants (`insert` and `update` on `batch` for `authenticated`). The connector's `get_week_plan` does not show the batch yet.

The pure rule for which meals can have a batch is `canHaveBatch` in `apps/web/lib/plan/meals.ts`, and the address is built by `reviewHref` and `weekBatches` in `apps/web/lib/plan/week-groceries.ts`.

## Leftovers prompt

Leftovers must be eaten or frozen, so Beryl can ask about them after a dinner is cooked (#372). It is optional, and the household decides: Settings, Household, "Ask about leftovers after Cooked", stored in `household_settings.ask_leftovers` (default off). With it off, nothing changes.

- **When it asks.** The setting is on, the meal marked Cooked is a Weeknight meal (not a prep session, Frozen, or Leftovers), and the recipe makes more than the household eats. The rule is `shouldAskLeftovers` in `packages/core/src/plan/leftovers.ts`. With a household size (adults plus children, `householdSize`; there is no new size field), it asks only when the recipe's servings times the batch are more than the size. With servings unknown, or no size set, it asks.
- **How it looks.** Cooked sends the person to the week with a "Leftovers?" card above the days. It never blocks: the page works as before, and "None" only closes the card. A reload of the link with the setting turned off shows nothing.
- **Plan them.** A select of the days after the cooked day, to the end of next plan week (`leftoverDays`), prefilled with the first day that has nothing planned (`nextFreeDay`; the first day if every one is busy). It adds a Leftovers entry for the same recipe on that day. As for any Leftovers entry, it is not a cook and has no link to the dinner.
- **Freeze them.** Plans nothing. It sets `cooked_meals.leftovers_frozen` on the cooked row, and the Frozen picker then leads with a "Frozen leftovers" section for those recipes for 3 months (`frozenOfferFrom`), newest first, never a retired recipe. This is one flag on a cooked row, not a stock list. Undoing the cooked meal deletes the row and the flag.
- **None.** Closes the card and records nothing.
- **Asked once.** The card is hidden, and Plan them and Freeze them refuse, when the leftovers were already frozen or a Leftovers entry for the recipe is already planned in the offered days (`leftoversAnswered`). If the read for the card fails after the meal is saved, the error code is logged and the card is skipped.
- **Where.** The prompt follows Cooked on the Plan page. It also follows "Cooked today" on a recipe page, and "Mark cooked" at the end of cooking focus mode (#460), when that cook marked a planned meal (the recipe was planned for today and not yet cooked). The same card shows below the button, with the same rules, and "None" only closes it. A cook with no planned meal, and logging a cooked meal from the Plan page, do not ask.
- **Words.** The labels are plain. The card has one voiced line, "No rush."
- **Database.** `20261126170000_leftovers_prompt.sql` adds the two columns. `ask_leftovers` is updatable by `authenticated` through a column grant, under the existing admin and editor policy. `leftovers_frozen` has a column `update` grant and a new `cooked_meals` update policy for admins and editors. No other column of the log is writable, and `service_role` has no right on either.

## Picker sections

With no search, the picker shows two sections, each with its own `h2` and the normal section spacing: "Suggestions", then "All recipes". A suggested recipe is left out of "All recipes", so no recipe shows twice. A search shows only "Search results". If every recipe is already a suggestion, there is no "All recipes" section.

## The week

A plan week starts on the household's planning day (Settings, Household). With no planning day, it runs Monday to Sunday. This is the same week the temporary notes use (`weekEndsOnFor` in `packages/core/src/preferences/note-expiry.ts`). "Today" is the household date from `household_today()`, so the week turns over at midnight in the household time zone. The date maths is pure code in `packages/core/src/plan/week.ts`.

**Add the week to groceries.** A primary button under the week range puts the recipes of the week's meals in the grocery basket (#390): each main and its extras, in plan order, each at its planned batch. A sheet confirms and offers "Review and send" and "Send now" (see [Grocery sync](grocery-sync.md#the-basket)). A meal already marked cooked is left out, and a recipe that shows twice counts once. The basket takes at most `SEND_RECIPES_LIMIT` recipes. With more, the first ones are added and a small note says so. A week with nothing to add has no button. The pure part is `weekRecipes` in `apps/web/lib/plan/week-groceries.ts`.

An address with a bad date, or a date outside 2000 to 2199, shows the current week.

## The week opens at today (#445)

The current week opens at the day in focus, so it is on the first screen of a phone. Days before it fold into one row at the top.

- **The folded row.** "Earlier this week", then a short count, then Show, for example `Mon – Fri · 2 cooked · 2 not marked · 1 day off`. It is a `details` (`EarlierDays`), closed to start. Opening it shows those days as they are on any other week. A link to a day inside it (`#day-…`, such as back from adding a meal) opens it and scrolls to the day. On the first day of the week there are no earlier days, so the row is not drawn. The count (`foldSummary` in `apps/web/lib/plan/fold.ts`) is: meals marked cooked, including ones that were not planned; planned meals not marked cooked (a recipe main that is not Leftovers); and days with a Day off note. A part that is zero is left out, and an empty row says "Nothing planned".
- **The focus card.** A thicker accent border, the accent tint as its ground, and a filled badge. Text on it is `--text` and `--accent-tint-text` (`--muted` is only 4.49:1 on the dark tint, so the card swaps it), and the badge is `--on-accent` on `--accent`. `plan-focus.test.ts` checks 4.5:1 in both themes. The card has `aria-current="date"`.
- **Other weeks.** A past week folds all seven days into one row, "Past week", with the same count. A future week shows full cards as before.
- **Which day is in focus.** `focusDay` in `packages/core/src/plan/focus-day.ts`, from the current instant and the household time zone (`household_settings.timezone`, the setting `household_today()` reads; no zone means UTC):

| Household time     | Focus day     | Badge                          |
| ------------------ | ------------- | ------------------------------ |
| 4:00am to 9:59pm   | that date     | "Today"                        |
| 10:00pm to 11:59pm | the next date | the day name, such as "Monday" |
| midnight to 3:59am | that date     | the day name                   |

So after 10pm the next day's card is the focus and the old day folds up. Between 10pm and 4am the focus card keeps its day name and does not say Today. The table is tested at 9:59pm, 10:00pm, 3:59am, and 4:00am in New York and London, with daylight saving, month, and year ends. The page asks for the focus on every request (`loadPlanWeek`, and the page is `force-dynamic`), and with no `?week=` it shows the week that holds the focus, so after 10pm on the last day it shows next week. Everything else that depends on the day (the Cooked button, "Log a cooked meal", the week's groceries) still uses the household date from `household_today()`.

- **A new day.** `PlanFocus` keeps the last focus day it showed in `localStorage` (`beryl:plan-focus-day`; a blocked store is ignored). When the focus day is not that one, the card plays a 300 ms arrival. A device that never showed Plan before does not animate. With `prefers-reduced-motion: reduce` there is no animation, and the card just shows its end state. On load it scrolls the focus card into view, unless the address names a day.
- **Left open.** The page checks the day again when it becomes visible (`visibilitychange`) and once a minute. When the focus day, its label, or the household date has changed it calls `router.refresh()`, at most once every 30 seconds so a clock that disagrees with the server cannot loop.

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
| `slot`                      | `plan_slot`: `weeknight_meal` (the default), `prep_session`, `leftovers`, or `frozen`.                         |
| `recipe_id`                 | The recipe, or null for a note. Deleting the recipe removes it from the plan (`on delete cascade`).            |
| `note`                      | Free text, 1 to 120 characters, for an entry with no recipe. Exactly one of `recipe_id` and `note` is set.     |
| `meal_id`                   | Null for a main. For an extra, the plan entry of its main (`on delete cascade`). Set on insert, never changed. |
| `is_extra`, `main_is_extra` | Generated from `meal_id`. They exist so one foreign key can hold the rules below.                              |
| `is_note`, `main_is_note`   | Generated from `note` and `meal_id`. They let the same foreign key keep extras off a note.                     |

- A day can hold several meals, such as a prep session and a weeknight meal.
- The same recipe cannot be in the same slot on the same day twice (`plan_entries_day_slot_recipe_key`). That index also serves the week query. A null recipe never clashes in it, so notes have their own key: the same note cannot be in the same slot on the same day twice (`plan_entries_day_slot_note_key`, where `note` is not null). Different notes on one day are fine.
- Checks: `plan_entries_recipe_xor_note` (exactly one of recipe or note), `plan_entries_note_length` (1 to 120 characters, not blank), and `plan_entries_extra_has_recipe` (an extra has a recipe). The extras foreign key now reads `(meal_id, main_is_extra, main_is_note, planned_on, slot)`, so an extra can only hang from a recipe main.
- **Why columns, not a table.** Extras need the same day, slot, recipe, cooked link, and policies as a main, so they are rows of the same table. One composite foreign key, `(meal_id, main_is_extra, planned_on, slot)` to `(id, is_extra, planned_on, slot)`, makes the database enforce three rules: extras are deleted with their main; an extra hangs from a main, never from another extra, and a main with extras cannot become an extra; an extra shares its main's day and slot, so a main with extras cannot move to another day. Rows from before this change have a null `meal_id`, so they are mains.
- Only `planned_on`, `slot`, `recipe_id`, `note`, and (on insert) `meal_id` are writable. Row-level security is unchanged: admins and editors only.
- Adding `frozen` to the enum adds no function or view change: nothing in the database lists the slots.
- Planned is not cooked. Nothing here records that a meal was eaten. That is the cooked log: see [cooked-log.md](cooked-log.md).

## Not done yet

- Linking leftovers to the prep session or dinner they come from is its own issue (split from #23 in review). Until then the picker says there is no link (see Meal kinds).
- Marking favourites automatically from cook frequency is a follow-up issue (split from #25 in review).
- The connector's planning context (#26) must return meals with their extras.
