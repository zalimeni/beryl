# Stock check

Things run out. Beryl keeps a level for each item that the household has in the larder, lowers it as recipes use the item, and suggests buying when it runs low (#376, #436).

## Levels

A level is one of **Plenty**, **Some**, **Running low** (`low`), and **Out** (`out`). A person sets one by tapping a chip, or answers the simple question in the grocery review: **Have it** saves Some and **Need it** saves Out. An answer always resets the estimate.

## What the person sees

### Grocery review

In the review step (see [Grocery sync](grocery-sync.md#4-review)), each `pantry` group with a catalog ingredient, and any group with a kept answer, shows **Have it** and **Need it**. Salt, water, and ice never ask.

- **Never answered, or the answer is old enough.** Nothing is selected. A line says "Not checked lately." A pantry group stays unticked until the person answers.
- **Answered within the interval.** The last answer is selected, and a line says "Some, checked 3 days ago." (or "checked today", "checked yesterday"). Plenty and Some leave the group unticked, so nothing is sent. Running low and Out tick it.
- **Probably low.** In smart mode, cooking lowers the estimate (see below). When it reaches Running low, the group is pre-ticked, nothing is selected, and the line says "Probably running low." ("Probably out." at Out). The person can untick it, or press **Have it** to reset.
- **Adjust.** A small **Adjust** link on the row opens the level chips: Plenty, Some, Running low, and "Out, buy now". It is for an item that was wrongly flagged low, or when the person knows the level. Pressing a chip saves it at once. Running low and Out tick the group; Plenty and Some untick it. The chips are hidden by default: the simple choice is the normal way.
- **Pressing an answer** saves it at once, with the date, and sets the tick to match. The person can still tick or untick the group by hand for this send. A failed save shows a plain error and changes nothing.
- The **Fix** menu's **Have it** saves Some in the same way for a group with a catalog ingredient. A group with no catalog ingredient cannot be remembered, so the button only unticks it for this send.

"Send now" from the basket confirmation uses the same rule (`stockTicks`), so a "probably low" item is sent and an item the household has is not. Admins and editors may answer. They are the only members.

### The Pantry page

`/groceries/pantry` (a sub page of Groceries; see [Navigation](navigation.md#the-pantry-page)) lists the pantry-kind items that a recipe uses, and any item with an answer in the last 90 days. Each row shows the name, "Probably running low." when cooking has lowered it, the level chips (Plenty, Some, Running low, Out), and **Fast / Normal / Slow** with "2, 3 or 5 uses to a level". Rows change in place: a tap saves, with no Save button. A failed save shows a plain error and puts the old value back. Items start with what is out, then low, some, plenty, then items with no answer, each by name.

### The recipe page

A pantry ingredient line shows a small marker with its level ("Some", or "Stock?" when none is kept). Tapping it opens the same level chips under the line.

One chips component (`apps/web/components/stock-chips.tsx`) and one server action (`saveStockLevel`) serve the review, the Pantry page, and the recipe page. Fast / Normal / Slow has its own action (`saveStockLasts`).

### The stock mode

More, Household, "Stock question" (`household_settings.stock_mode`):

| Mode       | The review                                                                    | The estimate                            |
| ---------- | ----------------------------------------------------------------------------- | --------------------------------------- |
| Smart      | Asks when due, keeps a recent answer, pre-ticks a probably low item (default) | Used                                    |
| Always ask | Asks in every review, nothing selected, nothing pre-ticked                    | Not used                                |
| Never ask  | No question, no Adjust link, nothing pre-ticked: the person self-manages      | Not used; the Pantry page shows no burn |

In Never ask, the Pantry page and the recipe page still let a person set a level, but no estimate shows and the review does not use it.

## The ask-again rule

The rule is `stockState` in `packages/core/src/groceries/stock-check.ts`. It is pure, and its tests are table-driven.

- Days are calendar days in the household's time zone (the same zone that decides "today" elsewhere; empty means UTC).
- With an interval of N days, an answer given on day D is kept through day D + N - 1 and asked again on day D + N. With the default of 7, an answer given on Monday holds until the next Sunday, and the review asks again on the Monday after.
- An answer from the future (a clock that ran ahead) counts as today. An unreadable time counts as no answer. A bad setting falls back to 7.

The newest answer for an ingredient is the current one. A level of Running low or Out is kept for the interval too: the group stays ticked without asking again, then asks again after.

## The burn-down estimate

All of it is in `packages/core/src/groceries/stock-check.ts`, pure, with `it.each` tests. Heuristics, kept simple on purpose.

**Uses per cook** (`uses(line, batch, lasts)`). Each cook of a recipe that uses the item counts as uses, worked out from the recipe line at its own size, then multiplied by the batch (×2 counts double; a half batch counts half):

| Line                                               | Uses at ×1                                                    |
| -------------------------------------------------- | ------------------------------------------------------------- |
| Salt, water, ice                                   | 0 (never counted)                                             |
| A `pantry` item in tsp, dsp, or tbsp, up to 1 tsp  | 0.5 (a pinch, a dash, a quarter to one teaspoon)              |
| A `pantry` item in spoons, over 1 tsp up to 2 tbsp | 1                                                             |
| A `pantry` item in spoons, over 2 tbsp             | 2                                                             |
| A can, jar, packet, or other container             | One whole level: 3 uses (2 for Fast, 5 for Slow) for each one |
| Weight of 250 g or more (oz and lb converted)      | 2                                                             |
| Volume of 250 ml or more, or 1 cup or more         | 2                                                             |
| Anything else, or no amount                        | 1                                                             |

A recipe that has the item on two lines counts once, at the larger line. The kind is the line's own override, else the catalog kind.

**Estimate** (`estimate(lastAnswer, cooksSince, lasts)`). The item drops one level for every N uses since its last answer: N is 3 by default, 2 for **Fast**, and 5 for **Slow** (`USES_PER_LEVEL`). So Some, then three cooks, is Running low, and three more is Out. The level never goes below Out. An answer resets it. The estimate ignores an answer older than 90 days (`STOCK_ESTIMATE_DAYS`).

**Pre-tick** (`shouldPreTick(level, mode)`). True in smart mode when the level is Running low or Out.

**Cooks since the last answer.** They come from `cooked_meals` (a cook counts when its row was logged after the answer, `created_at`), with the batch from `plan_entries.batch` through `plan_entry_id`, and batch 1 for a meal that was not planned. Marking a meal cooked writes nothing new. The estimate is not stored: it is worked out when a page loads (`loadReviewStock` in `apps/web/lib/groceries/review-stock.ts`).

The catalog ingredient's "lasts" is `canonical_ingredients.stock_lasts` (`fast`, `normal`, `slow`; default `normal`). It sits on the catalog because it describes the item. A reset keeps the catalog, so it keeps "lasts".

## Data

- **`pantry_checks`**: `id` (uuid), `canonical_ingredient_id` (cascade on delete), `level` (`stock_level`: `plenty`, `some`, `low`, `out`), `checked_at` (database time), `checked_by` (the caller). One row per answer, insert only. Row-level security is on: admins and editors read and insert. The insert right covers only `canonical_ingredient_id` and `level`, so a client cannot set the time or the member. Nobody updates or deletes a row through the API. `service_role` holds no right. Migration `20261129120000_stock_levels.sql` replaced the old `have` column: `have = true` became Some and `have = false` became Out.
- **`canonical_ingredients.stock_lasts`**: `stock_lasts` enum, not null, default `normal`. Admins and editors update it through the existing catalog policy.
- **`household_settings.stock_mode`**: `stock_mode` enum (`smart`, `always`, `never`), not null, default `smart`. Admins and editors update it (column grant).
- **`household_settings.stock_check_days`**: 1 to 90, default 7 (database check). Edited on the Household settings page, "Ask about stock every (days)". It stays: it is the "ask again" interval. See [Preferences](preferences.md).
- A table rather than a column on `canonical_ingredients`, so each answer keeps its date and member, and an answer needs no update right on the catalog.
- A reset deletes the answers ([Reset](reset.md)). `reset_household_data()` was not changed: it already deletes `pantry_checks`, and the new columns are on tables it keeps.

## Next step

An interval for each ingredient (salt every few months, milk every week), with the household value as the default. The "lasts" setting is the first part of it. Not built.
