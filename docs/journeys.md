# Product journeys

This page says how a person moves through Beryl. It lists each journey as a sequence of steps. Each step names a page or an issue. Use it to decide when a journey is done.

Issues: #140. The review that asked for this page is [quality.md](reviews/2026-11-16-quality.md).

## Why this page exists

We build one issue at a time. Each issue can pass its own tests and still not join up with the next. A journey is done only when a person can do every step in order, on a phone, with real data.

Use these rules:

1. Check a feature against its journey before you call it done.
2. If a step has no page and no issue, file an issue. Add it to issue #36.
3. If you change a step, change this page in the same pull request.
4. Do not mark a step as working unless someone ran it. Tests alone do not count. Write "not checked on a phone" for such a step.

## How to read the journeys

- **Taps** is the target number of taps from the Home Screen app, when the person is signed in. It is a goal. We have not measured it.
- **Exists** means the code is on `main`. It does not mean a person has tried it on a phone.
- **Planned** means the work is not on `main`. The step names the issue that will add it.
- Nobody has yet used Beryl on a phone with real data. Every "Exists" below carries that limit.
- Issue states on GitHub can lag behind `main`. This page follows the code on `main`. The roadmap (issue #36) can still show such an issue as open.

## State of the app

| Tab                 | Page         | Works end to end today? | What it waits for                                                                                               |
| ------------------- | ------------ | ----------------------- | --------------------------------------------------------------------------------------------------------------- |
| Plan                | `/plan`      | Yes, in code and tests  | A check on a phone. Ranked options (#25) and the week's ingredients to the list (#299).                         |
| Recipes             | `/recipes`   | Yes, in code and tests  | A check on a phone with real data. Open items: #122 (Load more past 200), #49, #78.                             |
| Groceries           | `/groceries` | No                      | The `v2` design (#291) and its build issues, the phone spike (#124), and the `v2` Shortcut (#19).               |
| Import (in Recipes) | `/import`    | Yes, in code and tests  | A real Paprika export (#131) and twenty real links (#138). Not checked on a phone. Opened from the Recipes bar. |
| More                | `/settings`  | Yes, in code and tests  | A check on a phone. The Devices page makes the token that the sync Shortcut needs.                              |

Notes:

- The owner changed the grocery design on 21 Nov (#291): Beryl sends its own lines to Reminders and knows only those. People add other items in Reminders, not in Beryl. The Groceries page is rebuilt for this design (#297). Nothing takes a line to Reminders until the Shortcut exists. Journeys 7, 8, and 9 below follow the new design.
- The agent has no way in yet. The connector (#26, #27) and its sign-in (#46) are not built.

## Journey 1: First sign-in

Goal: a new person signs in and reaches the app.

| Step | What the person does                                             | Page                                  | Taps | State                           |
| ---- | ---------------------------------------------------------------- | ------------------------------------- | ---- | ------------------------------- |
| 1    | An admin creates the account in the Supabase dashboard.          | Supabase dashboard                    | n/a  | Exists. See [auth.md](auth.md). |
| 2    | The person opens Beryl and enters an email and password or code. | `/sign-in`                            | 3    | Exists. Not checked on a phone. |
| 3    | The first person claims the admin role. Later people wait.       | `/no-access`                          | 1    | Exists. Not checked on a phone. |
| 4    | The person adds Beryl to the Home Screen.                        | Safari. See [install.md](install.md). | 3    | Exists. Not checked on a phone. |
| 5    | The person signs in again in the Home Screen app.                | `/sign-in`                            | 3    | Exists. Not checked on a phone. |
| 6    | An admin adds another member and sets a role.                    | `/settings/members`                   | 4    | Exists. Not checked on a phone. |

Done when: a person with no account reaches the Recipes tab, and an admin can add the next person.

## Journey 2: Import a collection

Goal: move recipes in from another app or from the web.

| Step | What the person does                                                    | Page                         | Taps | State                                                                                                                                                        |
| ---- | ----------------------------------------------------------------------- | ---------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1    | Export recipes from Paprika. Choose the file.                           | `/import`, "From Paprika"    | 3    | Exists. Not checked with a real export (#131).                                                                                                               |
| 2    | Read the result: new, replaced, kept, skipped, pictures added.          | `/import`                    | 0    | Exists. Not checked on a phone.                                                                                                                              |
| 2a   | Choose Replace or Keep mine for each recipe you had edited.             | `/import`, "From Paprika"    | 2+   | Exists (#334). Paprika and links only. Not checked on a phone.                                                                                               |
| 3    | Add one recipe from a web link. If it is saved, Replace or Keep mine.   | `/import`, "Add from a link" | 3    | Exists. Replace is #334. Not measured on real links (#138).                                                                                                  |
| 4    | Send a link from Safari with the share-sheet Shortcut.                  | Safari, then `/import`       | 3    | Exists as a manual Shortcut in [install.md](install.md). The Shortcut spike (#5) is open.                                                                    |
| 5    | See why a link gave no recipe.                                          | `/recipes/to-fix`            | 1    | Planned: #78. Today the page shows a short error.                                                                                                            |
| 6    | Export Saved from Instagram. Choose the file, type the collection name. | `/import`, "From Instagram"  | 4    | Exists (#246). Not checked with a real export or from Vercel. Replaces saved posts that are not edited, asks about edited ones (#358). Reads 50 posts a run. |
| 7    | Read the report: imported, no recipe, failed. Carry on for the rest.    | `/import`                    | 1    | Exists. Failures go to To fix once per post.                                                                                                                 |

Done when: a real Paprika export, a real Instagram collection, and twenty real links give recipes with the right title and lines, and the person sees what failed.

## Journey 3: Mark recipes

Goal: say which recipes to keep or try.

| Step | What the person does                                                                     | Page                             | Taps | State                                        |
| ---- | ---------------------------------------------------------------------------------------- | -------------------------------- | ---- | -------------------------------------------- |
| 1    | Open a recipe from the list.                                                             | `/recipes`                       | 1    | Exists. Not checked on a phone.              |
| 2    | Set its status (`to_try` or `keep`), or rate it.                                         | `/recipes/[id]`                  | 1    | Exists. Not checked on a phone.              |
| 3    | Set the status of many recipes at once.                                                  | `/recipes`                       | 4    | Exists. Not checked on a phone.              |
| 4    | Add tags to group recipes, one in the editor or many in Select mode (Tag, then Add tag). | `/recipes/[id]/edit`, `/recipes` | 4    | Exists (#141, #534). Not checked on a phone. |

Done when: a person marks fifty imported recipes in a few minutes, and the list filter shows the marks.

## Journey 4: Clear the To fix list

Goal: fix the ingredient lines that Beryl could not read with confidence.

| Step | What the person does                                                                  | Page              | Taps | State                                                                 |
| ---- | ------------------------------------------------------------------------------------- | ----------------- | ---- | --------------------------------------------------------------------- |
| 1    | See the count on the To fix tab of Recipes. Open the tab.                             | `/recipes/to-fix` | 1    | Exists. Not checked on a phone.                                       |
| 2    | Open the "To fix" list.                                                               | `/recipes/to-fix` | 0    | Exists.                                                               |
| 3    | For each line: "Looks right", "Match to ingredient", "New ingredient", or "Fix line". | `/recipes/to-fix` | 2    | Exists. See [corrections.md](corrections.md). Not checked on a phone. |
| 4    | A match applies to every line with the same wording.                                  | `/recipes/to-fix` | 0    | Exists. See [needs-attention.md](needs-attention.md).                 |
| 5    | See new ingredient wordings, listed apart.                                            | `/recipes/to-fix` | 1    | Exists. See [needs-attention.md](needs-attention.md).                 |
| 6    | Open a recipe and fix a line there.                                                   | `/recipes/[id]`   | 3    | Exists. Not checked on a phone.                                       |

Done when: the count reaches zero for a real import, and a fix is still there after the recipe is saved again. Open work: #86 (triage of exported corrections) and #112.

## Journey 5: Add a recipe by hand

Goal: type a recipe from a card or from memory.

| Step | What the person does                            | Page            | Taps | State                                                                        |
| ---- | ----------------------------------------------- | --------------- | ---- | ---------------------------------------------------------------------------- |
| 1    | Press "Add recipe".                             | `/recipes`      | 1    | Exists.                                                                      |
| 2    | Type the title, the ingredients, and the steps. | `/recipes/new`  | 0    | Exists. The form keeps a draft on the device (#136). Not checked on a phone. |
| 3    | Save.                                           | `/recipes/new`  | 1    | Exists. Not checked on a phone.                                              |
| 4    | Read the saved recipe. Check flagged lines.     | `/recipes/[id]` | 0    | Exists. Not checked on a phone.                                              |

Done when: a person types a recipe on a phone, locks the phone halfway, and loses nothing. A photo of a card has no issue yet. File one before you build it.

## Journey 6: Find something to cook

Goal: choose a recipe for tonight.

| Step | What the person does                                                           | Page                     | Taps | State                                                                                                                 |
| ---- | ------------------------------------------------------------------------------ | ------------------------ | ---- | --------------------------------------------------------------------------------------------------------------------- |
| 1    | Search by word. The search reads titles, sources, notes, and ingredient lines. | `/recipes`               | 2    | Exists (#123). Not checked on a phone.                                                                                |
| 2    | Filter by status, role, time, review, or tag.                                  | `/recipes`               | 3    | Exists. Not checked on a phone.                                                                                       |
| 3    | Load more results past 200 recipes.                                            | `/recipes`               | 1    | Planned: #122. The "Load more" control has a known fault.                                                             |
| 4    | See what was cooked lately.                                                    | `/plan`, `/recipes/[id]` | 1    | Exists (#24): past weeks show what was cooked, and each recipe shows when it was last cooked. Not checked on a phone. |
| 5    | See ideas that favour recipes not made lately.                                 | Not built                | n/a  | Planned: #25 (option lists), then #32 (a "tonight" view).                                                             |
| 6    | Open the recipe.                                                               | `/recipes/[id]`          | 1    | Exists. Not checked on a phone.                                                                                       |

Done when: a person finds a recipe that uses a given ingredient in under ten taps, with a few hundred recipes in the list.

## Journey 7: Put its ingredients on the grocery list

Goal: send a recipe's ingredients to the household's Reminders list. Design: [Grocery sync](grocery-sync.md) (`v2`, #291).

| Step | What the person does                                                                                                                                                        | Page                      | Taps | State                                                                                |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | ---- | ------------------------------------------------------------------------------------ |
| 0    | Once per phone: install the Shortcut, paste the token, and pick the Reminders list.                                                                                         | iOS Shortcuts             | n/a  | Planned: #19. Spike: #124.                                                           |
| 1    | On a recipe, pick a batch if needed, then press "Add to groceries". A sheet confirms ("Added 8 items from Chilli"). Keep adding, or choose "Review and send" or "Send now". | `/recipes/[id]`           | 1    | Exists: #22. Batch: #381. Basket and confirmation: #390.                             |
| 2    | Review and send: the basket's recipes combine in one checklist. Pantry items are unticked and show the total needed, amounts can be edited, "Not sure" items get a kind.    | `/groceries/review`       | 1–3  | Exists: #22 (page), #294 (combine), #293 (kinds).                                    |
| 3    | Press "Send to list". Beryl queues one line per ingredient, combined with lines already waiting.                                                                            | `/groceries/review`       | 1    | Exists: #22, #296.                                                                   |
| 4    | Press "Send now" and pick "Beryl to Groceries". It adds the lines, marked "via Beryl", and confirms them.                                                                   | iOS Shortcut              | 1    | Planned: #126 (pull), #127 (routes), #19 (Shortcut).                                 |
| 5    | Two phones do not add the same line twice. An empty push is refused.                                                                                                        | `grocery-sync`            | 0    | Planned: #126, #127.                                                                 |
| 6    | See Beryl's lines: waiting ("Pending sync"), on the list, recently bought. See which list each phone sends to.                                                              | `/groceries`              | 1    | Lines by state: exists (#297). Device list names: planned (#298). Sync health: #145. |
| 7    | Tap a reminder's link in Reminders to open the recipe.                                                                                                                      | iOS Reminders, then Beryl | 1    | Planned: #126 (URL on the line). The spike (#124) checks that the URL can be set.    |

With nothing on the list, the Groceries tab shows the steps in plain text: plan meals or open a recipe, add to groceries, check the list, send it, then share the list to the "Beryl to Groceries" Shortcut (#299). The first step links to `/plan`. A week's ingredients start from the "Add the week to groceries" button on `/plan` (journey 9, step 6).

Hand-added items in Reminders stay on the phone. Beryl does not see them, and they do not appear in Beryl. The Groceries page says so in one plain line. Beryl has no form to type items.

Done when: a person adds a recipe's ingredients in three taps plus the review, the lines appear in Reminders at the next sync with the marker, and no hand-added item reaches Beryl.

## Journey 8: See what was bought

Goal: see what the household bought of Beryl's lines, and keep a lasting record.

| Step | What the person does                              | Page          | Taps | State                                                                              |
| ---- | ------------------------------------------------- | ------------- | ---- | ---------------------------------------------------------------------------------- |
| 1    | Check items off in Reminders.                     | iOS Reminders | n/a  | Depends on the Shortcut (#19).                                                     |
| 2    | Beryl records one purchase per bought Beryl line. | Database      | n/a  | Planned: #125.                                                                     |
| 3    | See recently bought Beryl lines.                  | `/groceries`  | 1    | Exists: #297.                                                                      |
| 4    | See purchase history over time.                   | Not built     | 1    | Planned after the MVP: #146. Each purchase already carries its catalog ingredient. |

Purchases of hand-added items are not recorded. What the household eats still comes from the cooked log ([Cooked log](cooked-log.md)).

Done when: a Beryl line bought on a phone shows in the history once, with its ingredient and recipes.

## Journey 9: Plan a week

Goal: choose meals for the week and see what was cooked.

| Step | What the person does                            | Page    | Taps | State                                                                                                                                                   |
| ---- | ----------------------------------------------- | ------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Open the week view.                             | `/plan` | 1    | Exists. Not checked on a phone.                                                                                                                         |
| 2    | Put a recipe on a day.                          | `/plan` | 3    | Exists. Swap and remove one meal too.                                                                                                                   |
| 3    | Pick from three to five options.                | `/plan` | 2    | Planned: #25.                                                                                                                                           |
| 4    | Mark a meal as cooked. Compare plan and actual. | `/plan` | 1    | Exists. Not checked on a phone.                                                                                                                         |
| 5    | Add a side or a dessert to a meal.              | `/plan` | 3    | Exists (#307). Not checked on a phone.                                                                                                                  |
| 6    | Add the week's ingredients to the grocery list. | `/plan` | 2    | Exists (#299, #390): "Add the week to groceries" puts the week's uncooked meals, extras too, in the basket and confirms. Review or send from the sheet. |
| 7    | Make a meal in a bigger or smaller batch.       | `/plan` | 2    | Exists (#381): the batch multiplies the amounts that go to groceries. Not checked on a phone.                                                           |

Done when: a person plans seven dinners, sends the ingredients to the list, and later marks meals as cooked.

## Journey 10: Ask Claude for ideas

Goal: ask Claude, in chat, for recipe ideas and a plan. Beryl makes no AI calls. Claude reaches Beryl only through the connector.

| Step | What the person does                                      | Page          | Taps | State                                  |
| ---- | --------------------------------------------------------- | ------------- | ---- | -------------------------------------- |
| 1    | Connect Claude to Beryl and sign in.                      | Consent page  | 3    | Planned: #46. The hosting spike is #3. |
| 2    | Claude reads recipes, the plan, and preferences.          | Connector     | n/a  | Planned: #26.                          |
| 3    | The connector ignores instructions hidden in stored text. | Connector     | n/a  | Planned: #63.                          |
| 4    | Claude writes notes, plans, and suggestions.              | Connector     | n/a  | Planned: #27.                          |
| 5    | The person reviews Claude's suggestions.                  | Review screen | 2    | Planned: #29.                          |
| 6    | A weekly task and a chat skill guide Claude.              | Claude        | n/a  | Planned: #30, #37.                     |

Done when: a person asks Claude in chat for dinner ideas. The answer uses recipes in Beryl and queues a suggestion that the person can accept.
