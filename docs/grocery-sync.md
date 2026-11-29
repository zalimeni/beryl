# Grocery sync

This page describes how Beryl sends grocery lines to the household's iCloud Reminders list, and how it learns what happened to them. It gives the design, the contract that the iOS Shortcut uses, what Beryl stores, the device token life cycle, and how to deploy the Edge Function.

Issues: #291 (design `v2`, owner decisions of 21 Nov). The build issues are listed in [Build order](#build-order).

## Status

- **The database functions and the routes are built.** The pull (#126), the push (#125), and the `/v2/pull` and `/v2/push` routes (#127) follow this page. No Shortcut uses `v2` yet.
- **Contract `v1` was removed on 29 Nov (#300).** Its routes answer 404, and its database functions, the list mirror table, and the queue's old acknowledgement columns are gone.
- The first Shortcut is minimal: it pulls, adds each title to the Reminders list, then pushes in the [acknowledge-only form](#push-request). It sends no snapshot yet.
- No part of the contract has run on a real phone. The phone spike (#124) confirms the Shortcuts details before the Shortcut is built (#19).
- The owner decided every design question on 21 Nov. See [Decisions (21 Nov)](#decisions-21-nov).

## The design (v2)

1. **Beryl sends its own lines to Reminders.** A person picks recipes, checks a review list, and presses "Send to list". Beryl queues the lines. The Shortcut adds them to the household's Reminders list.
2. **Beryl knows only its own lines.** Each reminder that Beryl adds carries a marker. Items that a person adds to Reminders by hand are not Beryl's business. Beryl does not read them, store them, or compare with them. Beryl has no form to type items: a person adds such items in Reminders.
3. **The phone filters.** The Shortcut sends back only marked reminders, so hand-added items never leave the phone. If Shortcuts cannot filter on the notes marker simply and reliably, the Shortcut sends every item and the server drops the unmarked ones before it writes anything.
4. **Each line has a state.** Beryl follows each of its lines from "waiting" to "on the list" to "bought" (or "removed"). A purchase is recorded once per line.
5. **Each response has a short `summary`.** The Shortcut shows it in a notification.

The Reminders list stays the place where the household shops. Beryl is one more writer to it.

### Words used on this page

| Word            | Meaning                                                                                                                    |
| --------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Line            | One row of `grocery_queue`: one thing to buy, for one or more recipes. One line becomes one reminder.                      |
| Beryl line      | A line that Beryl queued. Its reminder carries the marker.                                                                 |
| Hand-added item | A reminder that a person added in Reminders. It has no marker. Beryl ignores it.                                           |
| Buy-as kind     | How a household buys an ingredient: `pantry`, `whole`, or `measured`. It is stored on the catalog ingredient.              |
| Open line       | A line in the state `pending`, `claimed`, or `on_list`. It is waiting to be bought.                                        |
| Review step     | The checklist that a person sees before Beryl queues anything. Pantry items are unticked. Amounts can be edited.           |
| List name       | The name of the Reminders list that a device writes to, for example "Groceries". The person picks it when they install it. |

## Buy-as kinds

Each catalog ingredient (`canonical_ingredients`) has a buy-as kind. The kind is data, not code. A person can change it.

| Kind       | Examples                                    | In the review step                                                   | Line sent                                                                       |
| ---------- | ------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `pantry`   | Salt, a jar of spice, oil, flour            | Unticked ("have it?"). Shows the total amount that the recipes need. | One line, no amount. With "include amount" ticked, the line carries the amount. |
| `whole`    | Milk, eggs, bread                           | Ticked. No amount.                                                   | One line, no amount. Skipped when an open line for it exists.                   |
| `measured` | Fresh herbs, meat, fish, most vegetables    | Ticked, with the amount. Amount editable                             | One line with the amount, for example "Coriander · 2 bunches"                   |
| None yet   | A new ingredient, or a line with no catalog | Under "Not sure", with a kind picker                                 | As the kind that the person picks                                               |

- When the person picks a kind under "Not sure", Beryl saves it to the catalog ingredient for next time. Admins and editors can already update `canonical_ingredients` under RLS, so no new grant is needed.
- A line that matches no catalog ingredient has no row to save the kind to. A kind picked for it counts for this send only. The line stays in To fix, so the question comes back until a person matches the line.
- **Pantry items.** A `pantry` item goes to the list with no amount. The review step shows the total amount that the recipes need beside the item, for example "Cumin, 1 tsp needed. Have it?", so the person can judge. If the person ticks "include amount", the line carries the amount ("Cumin · 1 tsp"). A pantry line is skipped when an open line for the item exists, with or without the amount.
- **Kind per recipe.** A few ingredients differ by recipe (garlic: a head or a jar; lemon juice: lemons or a bottle; stock: cubes or a carton). The catalog gives the default. The recipe editor has an optional **buy-as override** on each ingredient line. It is collapsed and never prompted (#304, built). `save_recipe` keeps it when a save sends no `buyAs` key for the line, so an import or a line removal does not clear it. It is stored in `recipe_ingredients.buy_as` (nullable; null means "use the catalog"). In the review step the person can still change the kind or the amount for one send. When lines of one ingredient have different kinds, they are not combined (see [Combine](#2-combine)).
- **Starter values.** A migration (#293) sets a kind on the starter catalog rows from rules by catalog category, then a reviewed list of exceptions. See [Ingredient catalog](ingredient-catalog.md#buy-as-kinds).

## From a recipe to the list

### The basket

"Add to groceries" (a recipe page) and "Add the week to groceries" (Plan) do not open the review step. They put recipes in the household's **basket** (#390), so a person can keep planning and send once at the end. Every member can add. A member is an admin or an editor.

- **Where it lives.** The table `grocery_basket` (migration `20261129040000_grocery_basket.sql`) has one row for each recipe: `recipe_id`, `batch`, and who and when. The batch is one of 0.5, 1, 2, 3, 4, the same as `plan_entries.batch`. It holds recipes, not lines: the lines are built from fresh recipe data when the basket is reviewed or sent, as for any review. Both phones read the same table, so both see the same basket.
- **Adding twice.** A recipe is in the basket once. Adding it again keeps its place and takes the new batch, so it is never counted twice. To buy a recipe twice, set the batch.
- **Access.** Admins and editors read, add, change the batch of, and remove rows, through row-level security. `service_role` and `anon` hold nothing. No function was added. Deleting a recipe takes it out of the basket (`on delete cascade`). `reset_household_data()` deletes the basket too.
- **Limit.** The basket holds at most `SEND_RECIPES_LIMIT` (50) recipes, the most that the review takes. The app checks first, and a trigger (`grocery_basket_cap`) enforces it for any caller. Past that, the add says "The basket is full. Review and send it first." Adding a recipe that is already there only changes its batch, so it always works.
- **Confirmation.** After an add, a small sheet (`AddToBasketButton` in `apps/web/app/(app)/groceries/basket-confirmation.tsx`, on the shared `<Sheet>`) shows a check mark and one plain line: "Added 8 items from Chilli" (`addedText` in `packages/core/src/groceries/basket.ts`). With several recipes it counts them: "Added 12 items from 5 recipes". The number is the lines that "Send now" would send for this add, plus any flagged lines that a batch holds back (they go as written). Under it is a second line in the house voice ("2 recipes in the basket. …") and three actions: **Review and send**, **Send now**, and **Keep adding**. Nothing is sent by the add.
- **The badge.** The Groceries tab shows the number of recipes in the basket, in the same badge as the To fix count on Recipes (`BasketBadge`). No badge at zero. The hidden words say "3 recipes in the basket".
- **Review and send.** `/groceries/review` with no `recipes` address reviews the whole basket: the lines of every recipe combine as they do for any review, each recipe at its batch. A list "In the basket" at the top has **Take out** for each recipe, so one added by mistake can leave without a send. A `?recipes=` address still works and reviews just those recipes, as before.
- **Leaving the basket.** The rows of a basket send are deleted in the same transaction as the send, by `grocery_basket_send(p_lines, p_basket_ids, p_basket_batches)`. It is security invoker, so the delete runs under the caller's row-level security, and it calls `grocery_queue_send` (security definer, granted to `authenticated`) in the same transaction. It takes the same advisory lock first. The caller passes the id and batch of each row the page loaded. If any row is gone (another phone sent it or took it out) or has a new batch (the recipe was added again meanwhile), the function raises `P0001` and nothing is queued or deleted, and the app says "Sent from another phone. Reload the page.". A failed send rolls the delete back, so the basket stays. Both `sendBasketNow` and the basket path of `sendReview` use it: the review page carries the row ids and batches (`basket`). A `?recipes=` review has no basket rows and uses `grocery_queue_send` as before, then removes those recipes from the basket by recipe id.

#### Send now

"Send now" in the confirmation sends the whole basket with no review page. It runs the same path as the review: `planSend`, then `sendGroceryLines` (`grocery_queue_send`), in `sendBasketNow` (`apps/web/app/(app)/groceries/basket-actions.ts`). It reads the stock answers first and refuses if they cannot be read (the defaults would be wrong), and uses one time for the read and the ask-again rule. It rebuilds the draft from fresh recipe lines and open lines, so a send by another phone is seen, and a merge carries the combined amounts. One send runs at a time for each person. Then the sheet shows the same share-sheet step as the Groceries page (`SendNow`, "Send now" or "Copy for Shortcut"), with the counts.

The choices are the review's own defaults with nothing changed (`sendNowDefaults` in `packages/core/src/groceries/basket.ts`):

| Case                                                | What "Send now" does                                                                                                                                                                                                                                                                                 |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `whole` and `measured` groups                       | Sent, ticked. A `measured` amount is the combined amount, not edited.                                                                                                                                                                                                                                |
| `pantry` groups                                     | Not sent (unticked), unless a kept stock answer says "Need it" or the estimate says low (below).                                                                                                                                                                                                     |
| A kept stock answer ([Stock check](stock-check.md)) | Applied as the review applies it (`stockTicks`, with the household `stock_mode`): within the interval, a level of plenty or some unticks the group, and low or out ticks it. In smart mode, cooks since the answer lower the level first, so "probably low" items are sent. Never ask ignores stock. |
| Already on the list                                 | Not sent. The recipe is not linked to the open line. The review would show it unticked as well.                                                                                                                                                                                                      |
| "Not sure" (no kind yet)                            | **Sent by name only**, as a `whole` line with no amount. The kind is not saved to the catalog. The sheet says how many went this way, so the person can fix the kind in the review next time.                                                                                                        |
| A flagged line that a batch cannot scale            | **Sent as written** with the batch, such as `bunch of asparagus • x2`, the same as the review's "Add as written".                                                                                                                                                                                    |
| Lines the recipe makes itself ("the sauce")         | Not sent, as in the review.                                                                                                                                                                                                                                                                          |

Why "Not sure" goes by name and is not left out: the recipes leave the basket after the send, so a line that was left out would be lost with no sign. A plain name on the list costs one glance in the shop. The same reason sends flagged lines as written. The send refuses, and keeps the basket, when nothing would be sent ("Nothing to send by default. Open the review to tick items."), when the basket is empty, and when a recipe is gone.

### 1. Collect

A person reviews the basket (see above), or opens the review step with `?recipes=`. Every member can do this.

Beryl reads the recipe lines (`recipe_ingredients`) of each chosen recipe. It skips a line when:

- the line is equipment (review reason `equipment`, or `isEquipmentItem(item)` from `packages/core/src/ingredients/equipment.ts` is true);
- the line names a part that the recipe makes itself ("all of the sauce" under "For the sauce", "pastry (see below)"), or a component recipe (course `component`) that a step of the method names. The rule is `findComponent` in `packages/core/src/ingredients/component.ts`, applied at review time by `markMadeInRecipe` (#375, see [Ingredient parsing](ingredient-parsing.md#component-lines-made-in-the-recipe)). "1 jar pasta sauce" is not a reference and is still sent;
- the line is a section heading with no item.

Skipped component lines show in a collapsed "Made in the recipe" list under the review. **Buy this instead** on one of them puts it back in the draft for this send only ("Leave it out" undoes it). The choice is sent as `buyInstead` (recipe id and position) and the server applies it again on its fresh read.

### 2. Combine

`packages/core/src/groceries/combine.ts` (#294) builds the draft. It is pure and table-tested.

1. **Group key.** Lines with the same catalog ingredient are one group. A line with no catalog ingredient is grouped by its normalised item text.
2. **Kind.** The effective kind of a line is its own override (#304) when it has one, else the catalog kind. With no kind, the group goes under "Not sure". When lines of one ingredient have different effective kinds, the ingredient is not combined: there is one line for each kind, each with its own recipes, and each part carries `conflict: true`. The review step flags it ("Lemons: two recipes buy this differently."). Lines of the same kind combine.
3. **Amounts.** Inside a group, Beryl adds amounts with the same unit ("1 onion" and "2 onions" give "3"). A range ("2–3 onions") counts as its upper end, because it is a shopping amount.
4. **Units.** Units convert only where the conversion is safe: the same dimension and the same ingredient. Other amounts are listed side by side: "Butter · 200 g + 2 tbsp". The safe conversions are g and kg, ml and l, and oz and lb. Spoons and cups are never converted: "2 tbsp + 1 tsp" stays as two parts. #292 widens this later, in one table.
5. **Count units** (cloves, bunches, tins) never convert. "2 tins + 400 g" stays as written.
6. **No amount.** A line with no quantity ("salt to taste") adds no amount. A group whose lines have no quantity has no amount.
7. **Recipes.** The group keeps the list of recipes it serves.
8. **Pantry total.** A `pantry` group keeps its combined amount, so the review step can show it. The line carries it only when the person ticks "include amount".

### Batch size

A batch (#381) is a factor of ½, 1, 2, 3, or 4 for a recipe. It comes from the review address (`?batch=<recipe id>:<n>,...`), which the recipe page sets from its chip and the plan sets from each planned meal. The page and the send action read it the same way, and the server checks every value against the five sizes.

- **Scale, then combine.** Each recipe line's amount is multiplied by its recipe's batch before lines are grouped and summed (`lineAmount` in `combine.ts`). So two recipes with the same measured ingredient combine after scaling: 200 g at ×½ and 300 g at ×2 give 700 g. Safe unit conversions happen after scaling. Scaled amounts round with `scaleAmount` (the same steps as the recipe page); at ×1 the amount is untouched.
- **Kinds.** `measured` and `whole` groups carry the scaled amounts. A `pantry` group sends no amount unless "include amount" is ticked, and then it is the scaled amount. Nothing about the kind rules changes.
- **Flagged lines.** A flagged line (`needs_review`) that has an amount cannot be scaled safely. At a batch other than 1 it is held out of the draft, and the review shows it under "Cannot scale" with two actions. **Fix line** opens the Fix line sheet on the recipe page (`fixLineHref`). **Add as written** sends the line's text with the batch appended, such as `bunch of asparagus • x2` (`x½` for a half), as a `whole` item with no amount. A line that is not chosen is not sent, and the page says so. The choice is sent as `asWritten` (recipe id and position), and the server checks again that the line is still held. A flagged line with no amount ("salt to taste") has nothing to scale and is sent as before. Equipment and made-in-recipe lines are never held.
- **Add the week (#438).** The Plan button adds only meals that need shopping: not cooked, not Frozen or Leftovers (with their sides and dessert), and not on a day before today in the household time zone. A recipe planned in a skipped meal and in a normal one still goes, from the normal one, at that meal's batch. See [Plan](plan.md#batch-size).
- **Send function.** `grocery_queue_send` is unchanged: it stores the amounts it is given.

### 3. Compare with open Beryl lines

Beryl looks only at its own open lines (states `pending`, `claimed`, `on_list`). It never looks at hand-added items.

| Kind               | An open Beryl line exists for the same group     | Result                                                                                          |
| ------------------ | ------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| `whole`, `pantry`  | Yes, in any open state                           | Shown as "Already on the list", unticked. The recipe is added to that line.                     |
| `measured`         | Yes, `pending` (not yet delivered to a phone)    | The amounts merge into the pending line.                                                        |
| `measured`         | Yes, `claimed` or `on_list` (already on a phone) | A new line with this send's amount only. Two lines ("Onions · 3", "Onions · 2") can show.       |
| Any                | No                                               | A new line.                                                                                     |
| `measured` (owner) | A hand-added "Coriander" is open in Reminders    | Beryl does not know. It sends its own line ("Coriander · 2 bunches"). This is owner decision 5. |

### 4. Review

The review step is a checklist (#22):

- Groups in recipe order, or by catalog food group. "Not sure" comes first.
- `pantry` groups are unticked until the person answers the stock question (below). Each one shows the total amount that the recipes need, for example "Cumin, 1 tsp needed. Have it?", and a tick box "include amount". All other groups are ticked.
- **Stock check (#376, #436).** Each `pantry` group with a catalog ingredient, and any group with a kept answer, shows **Have it** and **Need it** (never salt, water, or ice). "Have it" saves the level Some and "Need it" saves Out, at once. Within the household interval the review pre-selects the last answer and shows "Some, checked 3 days ago.". In smart mode, cooking lowers the estimate; at Running low the group is pre-ticked with the note "Probably running low.", and the person can untick it. A small **Adjust** link on the row opens the level chips (Plenty, Some, Running low, "Out, buy now"), for an item that was wrongly flagged or to set a level. The household's stock mode (More, Household) can ask every time or never. See [Stock check](stock-check.md).
- The amount of a `measured` group is a text field. The person can change it. Beryl sends the text as it is.
- The kind of a group can be changed for this send.
- Under "Not sure", each group has a kind picker. The pick is saved to the catalog ingredient when the group has one. For a line with no catalog ingredient, the pick counts for this send only, and the line stays in To fix.
- Each group has a "Fix" menu (#374). Admins and editors only:
  - **Buy as, "Always"** saves the picked kind to the catalog ingredient, replacing the one it has. It needs a catalog ingredient.
  - **Have it** saves the level Some for the catalog ingredient (the stock check, #376, #436) and unticks the group. It resets the estimate. The answer is kept for the household interval, not for good, because things run out. A group with no catalog ingredient is only unticked for this send.
  - **Remove from recipe** takes the line out of its recipe through the normal recipe save (`saveRecipe`), the same as deleting the line in the editor. It asks first, and the notice offers Undo, which saves the ingredients text from before and puts the removed line's own kind back. The editor records no correction for a line that is only removed, so this records none. The save does not count as a review.
  - Every fix reloads the page, so the draft is built again from fresh data. Picks for this send that no longer fit are dropped.
  - **Buy as, "Just this recipe"** saves the picked kind as the line's own override (`recipe_ingredients.buy_as`, #304), on every line of that ingredient in that recipe. Other recipes keep the catalog kind. Lines are matched by position and text, so a line that changed meanwhile is left alone. If only some lines saved, the page says so plainly ("Saved for 1 of 2 lines. The others had changed meanwhile. Reload the page and check them."). A recipe with its own kind shows it in the menu, with "Clear for this recipe", which sets the line back to the catalog kind. The menu always shows the kind the group has now ("Now: Whole.").
- One button: "Send to list". After the send, Beryl shows "Sync Groceries with Reminders" with a "Send now" button that hands the lines to the "Beryl to Groceries" Shortcut through the iOS share sheet. See [The share payload](#the-share-payload).

Labels in the review step stay plain. Any intro line follows [Voice](voice.md).

### 5. Send

"Send to list" calls `grocery_queue_send` (#296, built) through `sendGroceryLines` in `apps/web/lib/groceries/send.ts`. The function writes all lines in one transaction: new lines, merges into pending lines, and the recipe links. It returns how many lines it queued, merged, and skipped.

Each entry matches a group from `buildGroceryDraft`: `title` is the group name, `itemNorm` is the normalised item text (the name in lower case, singular), for a catalog group too, and never the catalog id (this is what `grocery_queue.item_norm` holds), and `mergeInto` is `existing.lineId` when `existing.action` is `merge`. The function decides each entry again when it runs, because a phone may have taken a line since the review:

- `whole` or `pantry`, with an open line of the same kind and the same ingredient: skipped, and the recipes are linked to that line.
- `measured`, with `mergeInto` naming a line that is still `pending` with the same ingredient: the amounts and the amount text are replaced, and the recipes are linked. A draft group holds only this send's amounts, so for a merge the caller sends the combined amounts (the open line's `amounts` plus the group's, through `sumAmounts`) and the combined text. The function stores what it is given, so the same merge sent twice gives the same line.
- Anything else: a new `pending` line. Its `url_path` is `/recipes/<id>` for one recipe and `/plan` for several.

The function stores `amounts` as `[]` when the amount text is null, and keeps only `quantity` and `unit` of each amount.

The review page and its action (#22) keep to these rules:

- **The action rebuilds the draft.** The page sends only what the person decided: the ticks, "include amount", edited amount text, and kind picks. `sendReview` in `apps/web/app/(app)/groceries/actions.ts` reads the recipe lines and the open lines again and builds the draft from them. Nothing the page says about amounts or open lines is trusted. The page reads the open lines again after every response, including a failure or a timeout, so a retry carries a fresh `mergeInto`.
- **Merge sends the combined amounts.** `mergeSendAmounts` in `packages/core/src/groceries/merge-send.ts` adds the open line's `amounts` to the group's through `sumAmounts` and gives the combined text. "Onions · 3" waiting, plus 2 more, is sent as "Onions · 5". If the person typed their own amount text, the numbers no longer describe it: the text is joined to the open line's text with " + ", and `amounts` is empty. The same applies when the open line has text but no amounts.
- **A claimed or sent line is not merged.** The draft gives a new line with this send's amount only, and the function decides again.
- **One send at a time.** The button is disabled while a send runs, and the action refuses a second call from the same person while one runs (within one server instance; the database takes its own lock). Sending the same measured amount again after a send finished adds it again, because the amounts of a repeat cannot be told apart from new ones.
- **Limits.** `title` and `itemNorm` are cut to 200 characters. A group with an empty name is not sent. Every ticked "Not sure" group needs a kind first: the action refuses otherwise, and so does the button.
- **Saving a kind.** A kind picked under "Not sure" for a catalog ingredient is saved with `update canonical_ingredients set buy_as = ... where buy_as is null`, after the send succeeds. A save that fails does not undo the send; the page says the kind was not saved. A line with no catalog ingredient saves nothing.
- **The basket.** The recipes sent leave the basket (see [The basket](#the-basket)).
- **After the send** the page shows the counts in a box headed "Sync Groceries with Reminders". The box lists the queued lines (`pending` and `claimed`) and the lines on the list, and has a primary button, "Send now". It calls `navigator.share({ text })` with the [share payload](#the-share-payload). The send action builds the text (`loadSharePayload` in `apps/web/lib/groceries/share.ts`) and returns it with the lists, so the press itself starts the share, as iOS requires. Where `navigator.share` is missing (desktop), the button reads "Copy for Shortcut" and copies the same text. "Send now" is disabled (`aria-disabled`, no action) when no line is `pending`. A plain hint says to pick "Beryl to Groceries" in the share sheet. A cancelled share does nothing.
- **The Groceries page** has the same "Send now" button in its "Waiting" section. The "Beryl Groceries Pull" Shortcut is not started from Beryl; a person runs it on the phone.

A member can send (admin or editor). Anyone else gets `42501`. Bad input gets `22023`, and a recipe or catalog ingredient that does not exist gets `23503`. Either way nothing is written.

## The marker

Each reminder that Beryl adds carries the marker in two fields:

| Reminder field | Value                                                                             | Example                                   |
| -------------- | --------------------------------------------------------------------------------- | ----------------------------------------- |
| Title          | The ingredient name, then `·` and the amount when there is one.                   | `Onions · 3`, `Milk`                      |
| Notes          | Start with `via Beryl`. Then `·` and the recipe names, cut to fit 500 characters. | `via Beryl · Chilli, Dal`                 |
| URL            | The recipe page for one recipe, the plan page for several.                        | `<app url>/recipes/<recipe id>?line=<id>` |

- Tapping the URL in Reminders opens the recipe in Beryl.
- The `line` parameter carries the line id. It lets Beryl find its line on a push even when a person edits the title or the notes. The web app ignores the parameter. The spike (#124) checks that Shortcuts can set and read the URL.
- `<app url>` comes from the Edge Function setting `BERYL_APP_URL` in the Supabase secret store. It is never in the repo. The database stores paths only.
- The ingredient name is the catalog name with a capital first letter, or the parsed item text when the line has no catalog ingredient.

## The phone-side filter and the server fallback

The Shortcut finds the reminders to send with "Find Reminders":

- **Filter on the phone (preferred).** List is the device's list, and Notes begins with (or contains) `via Beryl`. Only Beryl's reminders leave the phone. The push says `"scope": "marked"`.
- **Server fallback.** If the spike shows that the notes filter is not simple or not reliable, the Shortcut sends every reminder of the list, and the push says `"scope": "all"`. The Edge Function keeps an item only when its URL has a `line` parameter or its notes start with `via Beryl`. It drops every other item before the RPC. It stores nothing about a dropped item and logs nothing about it. The response gives only the count, `ignored`.
- The filter is the notes text `via Beryl`. Reminders are not tagged (owner decision, 26 Nov).

The Shortcut includes completed reminders from the last few days. The spike (#124) decides how many days.

## The list name per device

- The person picks the Reminders list once, when they install the Shortcut. The Shortcut keeps it as an install question.
- Each push sends the list name (`list`). Beryl stores it on the device for display: the Devices page and the Groceries page show "Sends to: Groceries".
- Beryl shows a warning when a device reports a list name that differs from the expected one, with the button "Use the new name". It does not catch two phones that were set up on different lists from the start. The owner expects the household to share one list name. The expected name is the name that the device first reported. The warning is visible but quiet, as in [Needs attention](needs-attention.md).
- Each line remembers the list name where a phone last saw it. A push from one list never marks lines on another list as removed. See [Line states](#line-states).

## Contract v2

### Endpoints

The endpoints are one Supabase Edge Function, `grocery-sync`. The base URL is:

```
<your-supabase-url>/functions/v1/grocery-sync
```

Replace `<your-supabase-url>` with the project URL. Never put the real URL in the repo.

| Call | Method | Path       |
| ---- | ------ | ---------- |
| Pull | `POST` | `/v2/pull` |
| Push | `POST` | `/v2/push` |

| Header          | Value                   | Required |
| --------------- | ----------------------- | -------- |
| `Authorization` | `Bearer <device token>` | Yes      |
| `Content-Type`  | `application/json`      | No       |

The token must belong to a device with the purpose `sync`. The function does not need a Supabase key. Do not send one.

### The share payload

After "Send to list", Beryl hands the waiting lines to the "Beryl to Groceries" Shortcut (share sheet, Text input) as text. The Shortcut adds each item to Reminders, then calls `/v2/push` with the ids in the [acknowledge-only form](#push-request). A second Shortcut, "Beryl Groceries Pull", uses `/v2/pull` for runs outside Beryl.

```json
{
  "ids": ["6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b", "7a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d"],
  "items": [
    { "title": "Onions · 3", "notes": "via Beryl · Chilli" },
    { "title": "Milk", "notes": "via Beryl · Dal" }
  ]
}
```

- `buildSharePayload` in `packages/core/src/groceries/share-payload.ts` builds the text. `ids[n]` is the id of `items[n]`.
- It holds every `pending` line, oldest first (`created_at`, then `id`), like the pull. The web app reads them as the signed-in member, under RLS.
- `title` and `notes` are the pull's `title` and `notes` for the same line: `formatLineTitle` and `formatLineNotes`, which match `grocery_sync_pull_v2` and `grocery_format_notes`. The recipe titles go in the pull's order (cleaned title in code point order, then recipe id).
- At most 100 lines go in, the most that a push accepts. If more wait, the first 100 go, and the page says how many are left. They go the next time.
- A shared line is not claimed. It stays `pending` until the Shortcut's push lists its id in `delivered`.
- The share carries no `urlPath`, so the reminders from a share have no link back to Beryl.

### Pull request

Send no body, an empty body, or `{}`, with or without `Content-Type: application/json`. The function ignores other fields.

### Pull response

```json
{
  "version": 2,
  "ok": true,
  "summary": "Beryl: 2 to add.",
  "count": 2,
  "more": false,
  "items": [
    {
      "id": "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b",
      "title": "Onions · 3",
      "notes": "via Beryl · Chilli, Dal",
      "url": "<app url>/plan?line=6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b"
    },
    {
      "id": "7a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d",
      "title": "Milk",
      "notes": "via Beryl · Dal",
      "url": "<app url>/recipes/<recipe id>?line=7a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d"
    }
  ],
  "ids": ["6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b", "7a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d"],
  "titles": ["Onions · 3", "Milk"],
  "notes": ["via Beryl · Chilli, Dal", "via Beryl · Dal"],
  "urls": ["<app url>/plan?line=6f1c…", "<app url>/recipes/<recipe id>?line=7a2b…"]
}
```

- `items` holds lines in the state `pending`, oldest first, at most 100. It also holds lines claimed by this device, lines whose claiming device was deleted, and lines whose claim is older than 10 minutes.
- The pull **claims** each line it returns, in one statement (`update ... returning`): state `claimed`, this device, now. Another phone that pulls within 10 minutes does not get the line. A pull that finds a line locked by another pull skips it. The pull claims only the lines it returns, never the extra one that shows `more`. This is #126.
- The database function `grocery_sync_pull_v2` returns `{ items, more }`, and each item is `{ id, title, notes, urlPath }`. The Edge Function adds the app URL (`BERYL_APP_URL`) to `urlPath`, builds the flat lists, `count`, and `summary` (#127). If `BERYL_APP_URL` is not set, `url` and `urls` hold the path as it is, for example `/plan?line=<id>`. A line with no stored path gets `/plan` as its path, so `urlPath` is never null. If a path does not start with a single `/`, the function uses `/plan?line=<id>` instead.
- `title` is the line title, then `·` and the amount when the line has one. `notes` is `via Beryl`, then `·` and the recipe titles in alphabetical order, cut on a whole title with `…` to fit 500 characters. These are the same texts as `formatLineTitle` and `formatLineNotes` in `packages/core`. `urlPath` is the stored path plus `?line=<id>`.
- Only a `sync` device can pull. A `recipes` token, a revoked one (revoking deletes the row, so it is unknown), or an unknown one gets the same 401.
- `ids`, `titles`, `notes`, and `urls` hold the same values as flat lists, in the same order. They are easier to use in Shortcuts.
- `more` is `true` when more lines wait. The next run gets them.
- The Shortcut adds each item as a new reminder in the device's list, with the title, the notes, and the URL.

### Push request

There are two forms. The **full push** sends `items` and a `scope`. The **acknowledge-only push** sends `delivered` and no `items`: the function calls the database with no items, so it records the delivered lines and the device's last use, and removes nothing and records no purchase. The first Shortcut uses this form. Its body is:

```json
{ "list": "Groceries", "delivered": "<line ids from the pull>" }
```

Omitting `items` means acknowledge only. Sending `"items": null` is not the same: it is refused (400). An empty `delivered` is valid. The pull returned nothing, and the push is a no-op that only updates the device's last-used time. iOS may drop an empty field, so a body with `list` and neither `items` nor `delivered` is the same acknowledge-only push with an empty list (200; the database gets `p_items: null` and `p_delivered: []`). This is safe because the acknowledge-only form never removes anything. A body with no `list` is refused (400).

The full push:

```json
{
  "list": "Groceries",
  "scope": "marked",
  "items": [
    {
      "title": "Onions · 3",
      "notes": "via Beryl · Chilli, Dal",
      "url": "<app url>/plan?line=6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b"
    },
    {
      "title": "Milk",
      "notes": "via Beryl · Dal",
      "url": "<app url>/recipes/<recipe id>?line=7a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d",
      "completed": true,
      "completedAt": "2026-11-14T09:30:00-08:00"
    }
  ],
  "delivered": [{ "line": "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b", "reminderId": "<if available>" }]
}
```

| Field        | Type                  | Required                     | Notes                                                                                                                                                                                  |
| ------------ | --------------------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list`       | text                  | Yes                          | The name of the Reminders list. Up to 100 characters, cleaned like every text field.                                                                                                   |
| `scope`      | `"marked"` or `"all"` | With `items`                 | `marked`: the phone sent only marked reminders. `all`: the phone sent every reminder; the server drops unmarked ones.                                                                  |
| `items`      | list                  | Yes, unless acknowledge-only | The marked reminders that are open, and those completed in the lookback window. Without `items` the push only acknowledges.                                                            |
| `allowEmpty` | `true`                | No                           | An empty `items` is refused unless this is `true`. The Shortcut sets it only after it counted zero marked reminders (#127). A full push needs it too when no item has a Beryl line id. |
| `delivered`  | list or text          | No                           | The lines from the pull that the Shortcut added. See below. Up to 100 after parsing (more is a 400).                                                                                   |

A full push is also refused (400, detail `No item has a Beryl line id.`) unless `allowEmpty` is `true` or at least one item carries a Beryl line id in its URL. Without any line id the Shortcut has probably not set the reminder URL, and every Beryl line on the list would look removed. The Shortcut must set the reminder URL (with the `line` parameter) when it adds a pulled item, before it uses the full form. Until then, use the acknowledge-only form.

`delivered` is a list, where each entry is a line id as text or `{ "line", "reminderId" }`, or one text. In Shortcuts a list variable put into a text field is joined with newlines, so a text is split on newlines, commas, and spaces. Only values that are a uuid are kept (any case, sent in lowercase). The rest are dropped and repeats are removed. An empty text or list means none.

Each item in `items`:

| Field         | Type                     | Required | Notes                                                                                                                                       |
| ------------- | ------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `title`       | text                     | Yes      | The reminder title. Stored on the line as last seen. Up to 200 characters.                                                                  |
| `notes`       | text                     | No       | Used for the marker check with `scope: "all"`. Not stored.                                                                                  |
| `url`         | text                     | No       | The line id is read from its `line` parameter. Up to 500 characters. Not stored.                                                            |
| `completed`   | `true`/`false`           | No       | Also accepts `"Yes"`/`"No"`, `"true"`/`"false"`, `1`/`0`. A missing or unreadable value counts as completed only when `completedAt` is set. |
| `completedAt` | text, ISO 8601 with zone | No       | For example `2026-11-14T09:30:00-08:00` or `...Z`. In Shortcuts, format the date as "ISO 8601". A date with no zone is ignored.             |
| `id`          | text                     | No       | A reminder identifier, if the spike shows that Shortcuts gives a stable one. Up to 200.                                                     |

- An item whose line id is not a uuid, or names no line, counts as `unknown`.
- Two items with the same line id are merged: open when any copy is open, with the latest completion date. A reminder that a person copied by hand, with the URL, has the same line id as the original, so the two merge.

The Edge Function (#127) passes the cleaned push to `grocery_sync_push_v2(p_token_hash, p_list, p_items, p_delivered)` (#125, built). A rare deadlock (`40P01`) is retried once. In the acknowledge-only form `p_items` is null:

- `p_list` is `list`, 1 to 100 characters.
- `p_items` is a list of at most 500 objects `{ line, title, completed, completedAt }`. `line` is the id from the URL's `line` parameter, as text. `title` is text; a blank title counts as no title and keeps the line's last seen title. `completed` is `true`, `false`, or null. `completedAt` is null or ISO 8601 text with a zone. Other fields are ignored.
- `p_items` null means acknowledge only: only `p_delivered` is applied (pending or claimed lines become `on_list`); no sightings, purchases, removals, or claim release. `[]` is a snapshot of an empty list.
- `p_delivered` is null or a list of at most 100 line ids as text. An id that is not a uuid, or names no line, is ignored.
- The function checks the input again. A bad value raises SQLSTATE `22023` with a plain message, and nothing is written. A title over 200 characters is not refused, because matching is by line id: it is stored cut to 200 characters. A pulled title can be longer than 200 (the title, `·`, and the amount).

### Line states

Built: the pull (#126) and the push (#125).

| State     | Meaning                                                 | Set by                                                                                                                                               |
| --------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pending` | Queued. No phone has it yet.                            | `grocery_queue_send`. Push: a `claimed` line that the pushing device holds, and which is in neither `items` nor `delivered`, goes back to `pending`. |
| `claimed` | A phone pulled it. It may be in Reminders.              | Pull. A claim older than 10 minutes can be taken by another phone.                                                                                   |
| `on_list` | A phone saw it open in Reminders, or acknowledged it.   | Push: the item is open, or its id is in `delivered` while the line is `pending` or `claimed`.                                                        |
| `bought`  | A phone saw it completed. A purchase row exists.        | Push: the item is completed. One purchase per line, ever (#125).                                                                                     |
| `removed` | It was on the list and is gone without being completed. | Push: an `on_list` line whose `list_name` is this push's list, and which is in neither `items` nor `delivered`.                                      |

What a push does to a line, by its state before the push. "Same" means no change.

| The line in this push | `pending`     | `claimed`                                  | `on_list`                          | `bought`  | `removed`     |
| --------------------- | ------------- | ------------------------------------------ | ---------------------------------- | --------- | ------------- |
| In `items`, open      | `on_list`     | `on_list`                                  | Same                               | `on_list` | `on_list`     |
| In `items`, completed | `bought`, buy | `bought`, buy                              | `bought`, buy                      | Same      | `bought`, buy |
| Only in `delivered`   | `on_list`     | `on_list`, whichever device holds it       | Same                               | Same      | Same          |
| In neither            | Same          | `pending` if this device holds it, or same | `removed` if on this list, or same | Same      | Same          |

"Buy" records a purchase row, unless the line already has one.

Rules:

- A claimed line whose device was deleted keeps its state with no device, and any device may claim it. A pull right after a delete can therefore give the line to another device at once, so in rare cases a line can be added to Reminders twice; remove the duplicate by hand. This is current behaviour, pending an owner decision on a code change.
- A `removed` line that shows up again goes back to `on_list`. A `bought` line that shows up open goes back to `on_list`. Its purchase row stays, and a later completion records no second purchase.
- An absent `bought` line stays `bought`. Completed reminders leave the lookback window, and that is normal.
- A push from list "B" never marks a line last seen on list "A" as removed. A line in B's `items` is on B now, and its `list_name` becomes B.
- A `delivered` id counts even when another device now holds the claim: the reminder exists.
- A phone that pulls but whose push fails would keep its claims. So the device's next push sends each line that it holds, but did not report, back to `pending`, and any phone can pull it again.
- `status_at` moves only when the status changes. A line in `items` gets `list_name`, `last_seen_at`, and `last_seen_title`. A line that moves to `on_list` through `delivered` gets `list_name`. `claimed_device_id` and `claimed_at` stay as they are, except on the way back to `pending`, which clears both.
- A repeated push changes no line state and no purchase. Only the times of the sighting move: `last_seen_at` of each line in `items`, and the device's `last_used_at`, `last_push_at`, and `reported_list_name_at`. The `packages/db` tests check this for each scenario.
- A purchase row has `queue_id`, the line's `canonical_ingredient_id`, `item_key = 'q:' || queue_id`, the line's `title` (without the amount), and the device. The purchase time is `completedAt` when the item has one (`completed_at_source = 'reminders'`), else the push time (`'observed'`).

### The Groceries page

The page (#297) reads Beryl's own lines from `grocery_queue` by state, with recipe titles from `grocery_queue_recipes`. It shows three sections: "Waiting" (`pending` and `claimed`, oldest first), "On the list" (`on_list`, newest first), and "Recently bought" (`bought`, newest first, 20). A `removed` line is not shown. Only a `pending` line has a remove button, because the delete policy allows only `pending`. The page has no form to type an item, and says in one plain line that items added by hand in Reminders do not show here. `formatLine` in `apps/web/lib/groceries/format.ts` gives each line its text ("Onions · 3") and its label ("Pending sync" for `pending` and `claimed`, "On the list", "Bought"). Each section is one card. A line shows its text on the first line, with a smaller muted subline below it: the label (with the time, for a bought line) and then the recipes, for example "Pending sync · High Protein Monster Energy Bites". A `pending` line has a small "Remove" button at the right end of the row, 44px tall, with the accessible name "Remove <item>". "Send now" has a 20px gap above it.

### Push response

```json
{
  "version": 2,
  "ok": true,
  "summary": "Beryl: 1 bought, 1 added. 4 on the list.",
  "list": "Groceries",
  "listChanged": false,
  "seen": 2,
  "delivered": 1,
  "bought": 1,
  "removed": 0,
  "unknown": 0,
  "ignored": 0,
  "skipped": 0,
  "open": 4
}
```

| Field         | Meaning                                                                                                  |
| ------------- | -------------------------------------------------------------------------------------------------------- |
| `list`        | The expected list name stored for the device. The first push sets it when it is empty.                   |
| `listChanged` | `true` when the reported list name differs from the expected one.                                        |
| `seen`        | Items matched to a Beryl line, after items with the same line id are merged.                             |
| `delivered`   | Lines that moved from `pending` or `claimed` to `on_list`, through `items` or `delivered`.               |
| `bought`      | Purchases recorded from this push. A line that already has a purchase records none.                      |
| `removed`     | Lines that moved to `removed`.                                                                           |
| `unknown`     | Marked items whose line id is not a uuid or names no line, after items with the same line id are merged. |
| `ignored`     | Unmarked items dropped by the server (`scope: "all"` only). Always a count.                              |
| `skipped`     | Items with no usable title.                                                                              |
| `open`        | Beryl lines in `on_list` for this list after the push.                                                   |

`grocery_sync_push_v2` returns `list`, `listChanged`, `seen`, `delivered`, `bought`, `removed`, `unknown`, and `open` (#125). The Edge Function adds `version`, `ok`, `summary`, `ignored`, and `skipped` (#127).

The summary is one plain line for a notification. The acknowledge-only form says "Beryl: 3 added. 5 on the list." when lines were moved to `on_list`, and "Beryl: nothing new. 5 on the list." when none were A pull says "Beryl: 3 to add." or "Beryl: nothing to add.". In the acknowledge-only form `seen`, `bought`, `removed`, `unknown`, `ignored`, and `skipped` are 0, `delivered` is the number of lines moved to `on_list`, and `open` is the number of `on_list` lines on that list.

### Errors

Every error is JSON with the same shape:

```json
{
  "version": 2,
  "ok": false,
  "error": "unauthorized",
  "summary": "Beryl: this device is not allowed to sync. Check its token."
}
```

Some errors also have a `detail` field with one sentence.

| Status | `error`              | When                                                                                                                                                                                                                                                                                                      |
| ------ | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `bad_request`        | The body is not a JSON object. `items` is present but not a list. `items` is empty, or has no Beryl line id, without `allowEmpty: true`. `list` is missing or not valid. `scope` is missing or not valid when `items` is sent. `delivered` is not a list or text, or has more than 100 ids after parsing. |
| 401    | `unauthorized`       | The token is missing, malformed, unknown, revoked, or not for the purpose `sync`. All five look the same.                                                                                                                                                                                                 |
| 404    | `not_found`          | The path does not end in `/pull` or `/push`.                                                                                                                                                                                                                                                              |
| 405    | `method_not_allowed` | The method is not `POST`.                                                                                                                                                                                                                                                                                 |
| 413    | `too_large`          | The body is over 256 KiB, or `items` has more than 500 entries.                                                                                                                                                                                                                                           |
| 500    | `server_error`       | Something else failed. Try again later.                                                                                                                                                                                                                                                                   |

The Shortcut should show `summary` for an error too.

### Limits

| Limit              | Value     | What happens when it is passed |
| ------------------ | --------- | ------------------------------ |
| Request body       | 256 KiB   | 413                            |
| Items in one push  | 500       | 413                            |
| Ids in `delivered` | 100       | 400                            |
| Items in one pull  | 100       | `more` is `true`               |
| `list`             | 100 chars | 400                            |
| Title              | 200 chars | The title is cut               |
| Notes              | 500 chars | The notes are cut              |
| `url`              | 500 chars | The URL is ignored             |
| `id`               | 200 chars | The `id` is ignored            |

### Text cleaning

Item text is untrusted. Before Beryl uses any text, it removes control characters, zero-width characters, and bidirectional controls. It collapses whitespace and normalises the text to Unicode NFC. It uses `cleanTextLine` from `@beryl/core`. The web app shows the text as plain text, never as HTML.

## What Beryl stores

Beryl stores its own lines, their states, and one purchase per bought line. It stores nothing about hand-added items: no title, no count per item, no notes, no URL.

This section is the data plan. The #295 changes are built (`supabase/migrations/20261122170000_grocery_sync_v2_tables.sql`): the `grocery_line_status` enum, the new `grocery_queue`, `grocery_devices`, and `grocery_purchases` columns, and the `grocery_queue_recipes` table. The functions come in #296, #126, and #125. Each change below names its build issue. Every migration follows `AGENTS.md` rules 4 to 6 and [the migration workflow](../supabase/README.md).

### New enums

| Enum                  | Values                                               | Issue        |
| --------------------- | ---------------------------------------------------- | ------------ |
| `device_purpose`      | `sync`, `recipes` (replaces the device role)         | #303         |
| `grocery_buy_as`      | `pantry`, `whole`, `measured`                        | #293         |
| `grocery_line_status` | `pending`, `claimed`, `on_list`, `bought`, `removed` | #295 (built) |

### Changed and new tables

| Table                   | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Issue      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- |
| `canonical_ingredients` | Add `buy_as grocery_buy_as` (nullable). Null means "not sure". A second migration sets starter values on catalog rows where it is null.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | #293       |
| `grocery_queue`         | Add `status grocery_line_status not null default 'pending'`, `status_at timestamptz not null default now()`, `canonical_ingredient_id uuid` (references `canonical_ingredients`, `on delete set null`), `item_norm text`, `buy_as grocery_buy_as`, `amount_text text` (up to 200), `amounts jsonb not null default '[]'` (a list of `{quantity, unit}`), `url_path text`, `claimed_device_id uuid` (references `grocery_devices`, `on delete set null`), `claimed_at timestamptz`, `list_name text`, `last_seen_at timestamptz`, `last_seen_title text`, `reminder_id text`. `title` stays: it is the ingredient name, without the amount. | #295       |
| `grocery_queue_recipes` | New. `queue_id uuid` (references `grocery_queue`, `on delete cascade`), `recipe_id uuid` (references `recipes`, `on delete cascade`), primary key on both. It links a line to the recipes it serves. No serial key.                                                                                                                                                                                                                                                                                                                                                                                                                        | #295       |
| `grocery_devices`       | #303: replace `role` with `purpose device_purpose not null`. #295: add `list_name text` (the expected name; up to 100), `reported_list_name text`, `reported_list_name_at timestamptz`.                                                                                                                                                                                                                                                                                                                                                                                                                                                    | #303, #295 |
| `grocery_purchases`     | Add `queue_id uuid` (references `grocery_queue`, `on delete set null`) with a unique index where it is not null, and `canonical_ingredient_id uuid` (`on delete set null`). A purchase has `item_key = 'q:' \|\| queue_id`.                                                                                                                                                                                                                                                                                                                                                                                                                | #295       |
| `recipe_ingredients`    | Add `buy_as grocery_buy_as` (nullable): the optional per-line override. `save_recipe` carries it. Built (`20261126040000_recipe_ingredient_buy_as.sql`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | #304       |

The queue has no insert grant for people: typed items do not exist. Lines enter through `grocery_queue_send` only. #295 revoked the old insert grant and dropped the insert policy.

Built in #295, in addition to the columns above:

- A check: a `claimed` line has `claimed_at` set. The device is not required.
- Length checks: `amount_text` 200, `url_path` 300, `list_name` 100, `last_seen_title` 200, `reminder_id` 200. `amounts` must be a JSON array. The two device list-name columns are not blank when set, and at most 100.
- Two indexes on `grocery_queue`: `(status, created_at)` where the status is `pending` or `claimed`, and `(canonical_ingredient_id)` where the status is open (`pending`, `claimed`, or `on_list`). `grocery_queue_recipes` has an index on `recipe_id`. `grocery_purchases` has a unique index on `queue_id` where it is not null.

Also in #317: `set_updated_at()` no longer grants execute to any API role. It is a trigger function, so triggers still run it.

### Grants and RLS

Production has no grocery data, so no data migration is needed. Each new column gets its grants in the same migration.

| Object                          | `authenticated`                                                                                                                                                                                                                                                     | `service_role` | `anon` |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | ------ |
| `canonical_ingredients.buy_as`  | Covered by the table grant (select, update). Policies: admin and editor.                                                                                                                                                                                            | None           | None   |
| `grocery_queue` new columns     | Select only. No insert or update grant on them: only `grocery_queue_send` and the sync functions write them.                                                                                                                                                        | None           | None   |
| `grocery_queue` delete policy   | Replace `delivered_at is null` with `status = 'pending'`. Members only.                                                                                                                                                                                             | None           | None   |
| `grocery_queue_recipes`         | Select. Policy: members (admin and editor).                                                                                                                                                                                                                         | None           | None   |
| `grocery_devices` columns       | Add the three list-name columns and `purpose` to the column-level select grant (the grant lists columns). Insert on `purpose` (admin or editor, when the device is added; #303 grants it). Update on `list_name` only. Policies: admin, or the editor who added it. | None           | None   |
| `grocery_purchases` new columns | Covered by the table select grant.                                                                                                                                                                                                                                  | None           | None   |

### New functions

Each function revokes execute from `public` and `anon`, and grants execute only to the roles below, in the same migration (`AGENTS.md` rule 5). Each is `security definer` with `set search_path = ''`, except the internal helper, which is `security invoker` with the same search path.

| Function                                                                                               | Execute         | What it does                                                                                                                                                                                                                                                                                                                                                                                                            | Issue |
| ------------------------------------------------------------------------------------------------------ | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `grocery_queue_send(p_lines jsonb) returns jsonb`                                                      | `authenticated` | Built (#296). Checks that the caller is a member (`current_member_role()` is not null). Writes new lines, merges into pending lines, skips `whole` and `pantry` lines with an open line, links recipes. One transaction, under a lock, so a `whole` or `pantry` line sent twice adds no second line. A `measured` line sent twice without `mergeInto` gives two lines.                                                  | #296  |
| `grocery_sync_pull_v2(p_token_hash text, p_max_items integer default 100) returns jsonb`               | `service_role`  | Claims and returns lines, with title, notes, and URL path composed from the line and its recipes.                                                                                                                                                                                                                                                                                                                       | #126  |
| `grocery_format_notes(p_titles text[]) returns text`                                                   | none            | Internal helper of the pull: the notes text, same as `formatLineNotes`. Stable, security invoker, no API grants.                                                                                                                                                                                                                                                                                                        | #126  |
| `grocery_sync_push_v2(p_token_hash text, p_list text, p_items jsonb, p_delivered jsonb) returns jsonb` | `service_role`  | Built (#125). Applies the [line state rules](#line-states), records at most one purchase per line, stores the reported list name on the device, and sets the expected name when it is empty. Takes its own advisory lock, then the `grocery_queue_send` lock (the send locks rows in entry order), then locks rows in id order, so it cannot deadlock with a send; the pull skips locked rows. One push runs at a time. | #125  |

The Edge Function does the `allowEmpty`, `scope`, and marker checks before it calls the push function. The push function never receives an unmarked item.

`service_role` keeps no privilege on any table (#152). It can run the sync functions only.

### Who can read and write (v2)

| Table                   | Read                                             | Write through the API                                                                                                             |
| ----------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `grocery_devices`       | Admins: all. Editors: their own. Never the hash. | Admins and editors: issue (with a purpose). Admins any device, editors their own: rename, set `list_name`, and revoke (a delete). |
| `grocery_queue`         | Admins, editors                                  | Through `grocery_queue_send` only. Delete a `pending` line.                                                                       |
| `grocery_queue_recipes` | Admins, editors                                  | None. `grocery_queue_send` writes it.                                                                                             |
| `grocery_purchases`     | Admins, editors                                  | None. The push function writes it.                                                                                                |

A member is an admin or an editor. There is no other role (#303).

## Decisions (21 Nov)

The owner decided these on 21 Nov. The full question list, with the options, is in pull request #301.

- **Buy-as per recipe line.** The catalog gives the default. The recipe editor has an optional override, never prompted (#304). The review step can change one send.
- **Merge.** A `measured` amount merges into an open Beryl line while the line is `pending`. After a phone has it, Beryl adds a new line.
- **Units.** Same units add. Only g and kg, ml and l, oz and lb convert. Spoons and cups are listed side by side. #292 widens this later.
- **List name.** Beryl compares a device's reported list name with the name the device first reported, and offers "Use the new name". The owner expects shared lists to have one common name.
- **Pantry.** A pantry item goes to the list with no amount. The review step shows the total amount needed, and "include amount" adds it to the line.
- **Not sure.** A kind picked for an ingredient with no catalog row counts for this send only. The line stays in To fix.
- **No typed items.** People do not type items on Beryl's Groceries page. They add hand items in Reminders.
- **Line identity.** The line id is in the reminder URL (`?line=`).
- **Filter.** The phone filters on notes that start with `via Beryl`. Reminders are not tagged (owner decision, 26 Nov).
- **No old contract.** `v1` was removed (#300, 29 Nov). Production has no devices, so there was no fallback.
- **No groceries role.** Members are admin or editor. A device token has a purpose, `sync` or `recipes`, picked when the device is added, never both (#303). The owner confirmed this, and that editors may add devices too: an editor sees and revokes the devices they added, and an admin sees and revokes every device.

## Build order

Work top to bottom. Items on one line can run in parallel. The roadmap (#36) holds the same order.

1. #124 (owner phone spike, with the `v2` checks). The agent steps 2 to 8 do not need the phone, so they go first.
2. #293 (buy-as kind and starter values); #294 (combine logic in `packages/core`); #303 (remove the groceries role; device purpose).
3. #295 (`v2` tables; needs the enum from #293 and the device change from #303).
4. #296 (send function); #126 (`v2` pull with claims); #125 (`v2` push, one purchase per line).
5. #22 (review step and send from a recipe); #127 (`v2` routes in the Edge Function, refuse an empty push).
6. #297 (Groceries page shows Beryl lines); #298 (list name per device and the warning); #299 (add the week from the plan); #304 (buy-as override in the recipe editor).
7. #300 (removed `v1` and the mirror; done 29 Nov).
8. #19 (the `v2` Shortcut and its guide; needs #124 and #127; the owner builds it).
9. #145 (sync health); #153 (rate limit per device token).

After the MVP: #146 (purchase history, Beryl lines only); #21 (stock hints from Beryl purchases). #20 is closed: a Beryl line already carries its catalog ingredient. #217 is closed: the groceries role is gone.

## Device tokens

### Format

A token is `bgs_` and then 43 base64url characters: 32 random bytes, 256 bits. The prefix helps secret scanners find a leaked token.

### Why a plain SHA-256 hash is enough

Beryl stores only the SHA-256 hash of the token. A slow password hash is not necessary, because the token is random and long. Nobody can guess it from a list of likely values. The database finds the device by its hash, so no code compares secrets, and a constant-time comparison is not necessary.

### Life cycle

1. **Issue.** An admin or an editor opens More, then Devices, enters a name, picks a purpose, and presses "Issue token". The purpose is `sync` (grocery sync only; selected first) or `recipes` (Add recipes only; see [Add recipes](add-recipes.md)). A token works only for its purpose, so a token in a grocery Shortcut on a shared phone cannot add recipes. The purpose cannot change later: revoke the device and add a new one. A device also stops working when the member who issued it is no longer a member: a sync token then gets 401, the same as an unknown token, and a recipes token gets 403. The web server makes the token with `crypto.randomBytes`, stores the hash, and shows the token once, with a copy button. Beryl does not store or log the token. If they lose it, they issue a new device. (The purpose replaces the device role of #268; see #303. A `recipes` token gets 401 from `grocery-sync`, the same as an unknown token. A `sync` token gets 403 from `recipes`.)
2. **Use.** The Shortcut sends the token in the `Authorization` header. The Edge Function checks its shape, hashes it, and passes the hash to the database. The database finds the active device with that hash, or refuses the call. Each accepted call records `last_used_at`, and `last_pull_at` or `last_push_at`.
3. **Revoke.** An admin, or the editor who added the device, presses Revoke. The token stops working at once. Revoking deletes the device row (#411), so it leaves the list and cannot be restored. Issue a new device instead. Lines it had claimed keep status `claimed` with no device (`claimed_device_id` is cleared), and the next pull by any other sync device takes them at once, without waiting for the 10 minute claim expiry. Delivered lines and purchases keep their data with a null device. Its Add recipes rate-limit counters go with it.

Never put a real token in the repo, an issue, a chat, or a log. The Edge Function never logs headers, tokens, hashes, or item text.

## How the parts fit

```
Web app (publishable key, RLS) ──▶ review step ──rpc──▶ grocery_queue_send ──▶ grocery_queue (+ grocery_queue_recipes)
Shortcut ──HTTPS──▶ Edge Function grocery-sync ──PostgREST rpc──▶ grocery_sync_pull_v2 / grocery_sync_push_v2
                    (checks shape, cleans, drops unmarked,         (security definer, one transaction)
                     adds BERYL_APP_URL to paths)
Web app (publishable key, RLS) ──▶ grocery_queue, grocery_purchases, grocery_devices, grocery_last_sync()
```

- The Edge Function uses the project's secret key for one thing: to call the sync functions through PostgREST. It reads `SUPABASE_SECRET_KEYS` (the `default` key), or `SUPABASE_SERVICE_ROLE_KEY` when the new keys are not set up. Supabase supplies both. For `v2` it also reads `BERYL_APP_URL`, which you set in the Supabase secret store.
- `service_role` can run the sync functions, and has no privilege on the grocery tables. The functions are `security definer`. They check the token hash and do all the work in one transaction. So a leaked hash alone is not enough to sync: the caller also needs the secret key.
- The web app uses no secret key. It reads and writes as the signed-in user, so RLS applies.
- Pushes run one at a time (an advisory lock), so two phones cannot interleave.

### Shared code

The request handling, the text cleaning, the snapshot preparation, the summary, and the token hash are in `packages/core/src/groceries/`. The combine logic (#294) goes there too, but the Edge Function does not need it. They have Vitest tests there. The Edge Function cannot import `@beryl/core` as a package, because the deploy bundles only `supabase/functions/`. So `supabase/functions/grocery-sync/core/` holds generated copies of the files it needs. Each copy has a header that names its source.

After you change a source file, run:

```bash
pnpm --filter @beryl/core vendor:functions
```

A test in `packages/core` fails when a copy is out of date.

## Deploy

### What deploys on merge

The Supabase GitHub integration applies new migrations when a pull request merges to the production branch. It also deploys the Edge Functions that `supabase/config.toml` declares, but only when the integration's "Deploy to production" option is on. It ignores the other settings in `config.toml` for production.

`supabase/config.toml` declares `grocery-sync` with `verify_jwt = false`. So:

- If "Deploy to production" is on, the merge applies the migration and deploys the function. You need no other step. [Deploy](deploy.md#supabase-migrations) tells you to turn it on.
- If it is off, apply the migration and deploy the function by hand.

### Why `verify_jwt = false`

The Shortcut sends a Beryl device token, not a Supabase JWT. With JWT verification on, the Supabase gateway refuses every call before the function runs. The function checks the token itself.

### Deploy by hand

Use the Supabase CLI from the repo root. Replace the placeholder. Never commit it.

```bash
supabase link --project-ref <your-project-ref>
supabase functions deploy grocery-sync --no-verify-jwt
```

`--no-verify-jwt` does the same as the `config.toml` setting. Use it if the CLI does not read the setting.

The function uses `SUPABASE_URL` and the secret key that Supabase supplies. `BERYL_APP_URL` (the web app's address, with no trailing slash) is optional. Without it the `v2` pull returns paths, not full URLs. Set it in the Supabase secret store before the first real Shortcut run.

### Check after deploy

Use a test device, and delete its token from your shell history after. These steps need one queued line. Send one from a recipe in Beryl first (review step, then "Send to list").

`BERYL_APP_URL` is optional for these steps. If it is not set, the `url` values in step 2 are paths such as `/plan?line=<id>`, not full addresses. Set it before the first real Shortcut run (see [Configuration](configuration.md#edge-function-setting)).

1. In Beryl, open More, then Devices. Issue a token named "Test" with the purpose `sync`.
2. Pull:

   ```bash
   curl -sS -X POST "<your-supabase-url>/functions/v1/grocery-sync/v2/pull" \
     -H "Authorization: Bearer <token>"
   ```

   Expect `"ok": true` and your queued line in `items`, with a `notes` text that starts with `via Beryl` and a `url` that ends with `?line=<id>` (it starts with your app address when `BERYL_APP_URL` is set, and with `/` when it is not). A second pull from the same token returns the same line. A pull from a second test device returns nothing for 10 minutes.

3. Push the line as open, and ack it:

   ```bash
   curl -sS -X POST "<your-supabase-url>/functions/v1/grocery-sync/v2/push" \
     -H "Authorization: Bearer <token>" -H "Content-Type: application/json" \
     -d '{"list": "Groceries", "scope": "marked", "items": [{"title": "Test", "notes": "via Beryl", "url": "<url from the pull>"}], "delivered": ["<line id>"]}'
   ```

   Expect `"seen": 1`. Open the Groceries page. The line shows as "On the list". Send the same request again and expect no change.

   The acknowledge-only form: send `{"list": "Groceries", "delivered": "<line id>"}` and expect `"ok": true` and a summary like "Beryl: 1 added. 1 on the list.". Send `{"list": "Groceries", "delivered": ""}` and expect status 200 too, and so for `{"list": "Groceries"}`.

4. Push the same item with `"completed": true`. Expect `"bought": 1`. Send it again and expect `"bought": 0`.
5. Push `{"list": "Groceries", "scope": "marked", "items": []}` and expect status 400. Push `{"delivered": []}` with no `list` and expect status 400. Push the empty `items` request again with `"allowEmpty": true` and expect status 200.
6. Revoke the test device. Send the pull again and expect status 401. A token with the purpose `recipes` also gets 401.
7. Look at the function logs. Confirm they hold no token and no item text.
