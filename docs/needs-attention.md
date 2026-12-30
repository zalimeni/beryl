# Needs attention

This page explains the needs-attention list. It shows problems that a person should look at. It shows them quietly.

Issues: #16, #12, #57, #69, #82, #84, #95, #129, #222, #223, #352, #401, #340. The list is the To fix sub tab of Recipes, at `/recipes/to-fix`. The page is `apps/web/app/(app)/recipes/to-fix/`. The list itself is in `apps/web/app/(app)/import/to-fix/`, and the queries are in `apps/web/lib/attention/`.

## The rule: visible but quiet

A problem must never be hidden. A problem must also never shout. So:

- Every problem shows up in the list.
- The only sign elsewhere is a small count on the Recipes tab, and on its To fix sub tab. It is a number, not an alert.
- Nothing blocks you. Nothing pops up. Nothing is urgent.
- A flagged item still works. A flagged ingredient line is saved and used as it is.
- Each entry keeps its source details, so you can see what went wrong.

## Who can use it

Admins and editors can see and change the list. Nobody else can. The database enforces this with row-level security. See [auth.md](auth.md). The pages only decide what to show.

## What appears in the list

The list is the To fix sub tab of Recipes, at `/recipes/to-fix`. The Recipes page has two sub tabs at the top, "Recipes" and "To fix". Each has its own address, so the back button and links work. The To fix tab shows the open count as a badge (see [The count](#the-tab-and-its-count)). The old addresses redirect there and keep a `?recipe=` pin and a `?limit=` value: `/attention` (a page redirect), and `/import?recipe=` and `/import?limit=` (redirects in `next.config.ts`). The Import page has no To fix section. Every link to the list in the app goes to `/recipes/to-fix` (`toFixHref()`). The list has these parts under the "To fix" heading.

### Ingredient lines to check

These are recipe ingredient lines where the parser or the matcher was unsure. See [recipes.md](recipes.md#flagged-lines) for the reasons.

The list reads them from the view `lines_to_fix`. It holds every flagged line (`needs_review`) except the new wordings below. It never copies them. When a line is fixed, it leaves the list at once.

A line that someone reported wrong always stays here, even when its only reason from the parser is the missing match. A person needs to read it.

Lines are grouped by recipe. The recipe title links to the recipe. For each line you see:

- the original text, as it was typed
- what was read: amount, unit, item, and note
- what the line is matched to, if anything
- the reason, in plain words

The section shows 10 recipes at first. "Show more recipes" adds 10, up to 100.

### New ingredients

Most flags after an import are not doubts. The reading is fine, but the item is not in the catalog yet. These are listed apart, one row per wording, with how many lines and recipes use it. The most used come first, up to 50.

They come from the view `unmatched_wordings`. A line is a new wording when all of these hold:

- it is flagged, and the missing match is its only reason (`flag_only_unmatched`)
- it has no ingredient yet
- it has an item (`item`), as the parser read it
- no person has fixed it (`fixed_at` is null)
- its latest correction is not `reported_wrong`

Each row has "Fix line", "Match to ingredient", and "New ingredient". The last two are the same forms as for a line. "Fix line" opens the [Fix line sheet](#fix-line) for one line with that wording (#340), with its ingredient pills and the amount, unit, and note. The sheet starts with no ingredient. When Save has an ingredient, the wording is remembered and the other lines with it are matched, as "Match to ingredient" does, and the message counts them ("Saved. The line is fixed, and 3 other lines now match."). That line gets two correction records, `matched_ingredient` and then `fixed_reading`; in the corrections export `fixed_reading` wins, as it is the later and fuller one. Without an ingredient only the one line is saved. If the match goes through and the save then fails, the line is matched and the sheet says so; saving again is safe. The two forms act on one line with that wording, and always remember the wording, so the same call matches every other line with it (see [Other lines with the same wording](#other-lines-with-the-same-wording)). The wording then leaves the list.

This also works when the ingredient's name is the wording itself, such as "New ingredient" with the name left as it starts. Nothing is remembered then, but every line with that wording is matched.

Every flagged line is in exactly one of the two lists.

### One rule for the marker and the badge

A recipe needs a check when it has at least one flagged line (`recipe_ingredients.needs_review`), whether the line is a line to fix or a new wording, or when it has no ingredient lines or no steps (#401). Every recipe whose page shows a "Check:" line has the marker in the recipe list (#386). Two things use that one rule, so they always agree:

- the count on the Recipes tab and the To fix sub tab: recipes that need a check (`attention_summary.recipes_needing_check`: a flagged line or a missing part, each recipe once), plus open items
- the marker on the recipe list (`recipe_list.needs_review`)

A recipe with a missing part has its own marker text, "No ingredients yet", "No method yet", or "No ingredients or method yet", which comes before the two texts below. `recipe_list.missing_ingredients` and `missing_steps` say which. `attention_summary.recipes_missing_parts` counts those recipes. Otherwise the marker has two texts, told apart by `recipe_list.unmatched_only`. It is true when every flagged line is only a new wording (none is in `lines_to_fix`). Then the marker reads "New ingredients to match". When any flagged line needs a person to read it, the marker reads "Some ingredients need a check".

The "To fix" list still splits the lines: lines to fix in one part, new wordings in the other. The sentence at the top counts the lines to fix (`flagged_lines`) and the recipes that have them (`recipes_with_lines_to_fix`), and the wordings are counted as new ingredients. A recipe with only new wordings is in the badge and has a marker, but has no lines in "Ingredient lines to check". On the recipe page, a line in `lines_to_fix` links to "Fix this line", which opens the [Fix line sheet](#fix-line) for that line on the same page. A flagged line that is a new wording links to "Match the ingredient", which opens the same sheet with the cursor in the ingredient field. Both links are `/recipes/<id>?fix=<line>` (see `fixLineHref` in `lib/nav/redirects.ts`), so a link from another page, a notification, or the connector lands on the line. If the page cannot read `lines_to_fix`, every flagged line gets the first link, as before.

### Recipes with no ingredients or method

Issue: #401. A recipe that has no ingredient lines, or no steps, is listed here, apart from the flagged lines. A recipe with neither is left out of the recipe list, search, the plan picker, and connector search, so this is where it shows (the failed imports below are separate). Each row has the title, what is missing ("No ingredients yet", "No method yet", or "No ingredients or method yet"), an Edit link to the recipe editor, and Delete, which asks twice. The list reads the view `recipe_list` (`missing_ingredients`, `missing_steps`), by title, up to 50. See [Recipes](recipes.md#missing-ingredients-or-method) for what counts as missing and where the hiding rule lives.

### Other items

These are problems that are not flagged lines. For example:

| Kind                        | Meaning                                  |
| --------------------------- | ---------------------------------------- |
| Import did not finish       | A recipe import failed.                  |
| Recipe is missing something | A recipe came in without a needed piece. |
| Grocery item not matched    | A grocery item could not be mapped.      |
| Needs a look                | Anything else.                           |

Each item shows its summary, its source details, and the date it was added. Dates are in the household time zone, set under Settings, then Household. With no zone set, they are in UTC. The details come from the `detail` column. They are shown as a small list. A value is a link only if it is a web address that starts with `http://` or `https://`. Everything else is shown as plain text.

A failed Instagram post (#509) also keeps its caption in `detail.caption`, cut to 5000 characters with hidden characters removed. The card shows it apart from the list, under "Caption from the post", in a collapsed block. It is untrusted text from a stranger: it is shown as plain text only, never as a link or markup, and nothing in it is followed. A post that failed in an earlier run gets its caption added to the open item the next time the import reads that post. A post that offers the recipe by message only (`recipe-by-message`) is not a failure in the Instagram import: it is counted with "No recipe found" and makes no item. In the share path it makes a To fix item with the summary "The post offers the recipe by message only." The share path keeps the caption the same way, has one open item per post, and can give the reason `recipe-in-images`: see [Why a post failed](add-recipes.md#why-a-post-failed).

Open items show newest first, up to 50. "Recently resolved" is a closed list of the last 20 resolved items. It is for reference.

When nothing needs attention, the section says "Nothing needs attention."

## What each action does

Every action on a line records a correction, so the fix is kept as a test case for the parser. See [Parsing corrections](corrections.md). The first reading is made on the server from the line's stored text. It does not come from the browser.

### Looks right

The line is fine as it is. This clears the flag. It keeps the current match. It records `confirmed_right`. The record and the flag change in one database call (`record_line_correction`).

### Match to ingredient

Pick a known ingredient. Type to search the list. A name or an alias both work.

This calls the database function `match_ingredient_line`. In one transaction it:

1. points the line at the ingredient
2. clears the flag
3. records `matched_ingredient`
4. adds an alias, if "Remember this wording" is on
5. matches the other lines with the same wording, when the wording is the ingredient's name or now an alias of it

If any step fails, nothing changes.

### Other lines with the same wording

A wording often turns up in many recipes. When "Remember this wording" is on and the wording is the ingredient's own name, or the call adds the alias, or the alias was already on this ingredient, the same call also matches every other line that:

- has the same item, as the parser read it when the line was saved (lowercase, spaces collapsed)
- has no ingredient yet
- has not been fixed by a person (`fixed_at` is null)

The app sends the stored item of the line you picked, not a fresh parse of its text, so a match on any line in a wording group reaches the whole group even after the parser has changed. A line saved before the item was stored has none, so the app falls back to a fresh parse for it. The correction record names the same wording.

Each of those lines gets the ingredient. Its flag is cleared only when the missing match was its only reason to be checked (`flag_only_unmatched`) and it was not reported wrong. A line with another reason, such as an alternative ("honey or maple syrup") or a bad amount, stays in the list with its match filled in.

These lines are matched by the system, not by a person. They get no `fixed_at` and no correction record. Only the line you acted on gets both. So the next save of their recipe reads them again, and the alias matches them there too.

Nothing else is matched when "Remember this wording" is off, when the wording already points to another ingredient, or when the wording is the name of another ingredient. In the last case, the alias may still be added, but those lines name the other ingredient, so they are left alone.

The item is stored by `save_recipe` (the `item` column). Lines saved before it existed have no item, so they are not matched this way until the button below reads them again, or the recipe is saved again.

### Match again with the catalog

A line is matched to the catalog when its recipe is saved. When the catalog grows later, or a line was saved before the `item` column existed, the line keeps the old result. The button "Match again with the catalog" at the top of the "To fix" section reads those lines again. Issue: #222.

- It takes the lines that have no ingredient and no `fixed_at`, in recipes the person can edit. Row-level security decides which those are, and refuses the write to any role but admin and editor.
- It reads each line's text again with the parser and the same matcher the save path uses (`matchLineItem`), so the rules live in one place.
- It sets `item` and `flag_only_unmatched` from the fresh reading, so old lines can appear under "New ingredients". When a line matches, it gets the ingredient. Its flag is cleared only when the line was flagged, nothing else is left to check, and it was not reported wrong. A line is never newly flagged. Amounts and units are never changed.
- Like the same-wording match, it records no correction and sets no `fixed_at`, so a line a person fixed is never touched.
- It reads 100 lines a press, in id order. The message says how many it matched and how many are left. When some are left, press again; the form carries the place to continue from. Repeating it is safe.

It needs no migration. Run it once after the first real import and after each catalog growth.

"Remember this wording" is on by default. The alias is the item the parser read from the line, such as `scallion`. Next time a recipe uses that word, it matches by itself.

No alias is added when the item is the ingredient's own name, when the parser found no item, or when the item is longer than 100 characters. If the wording is already an alias, it is left alone. Even then, the line is fixed. The message says which case it was:

| What happened                           | The message adds                                                                |
| --------------------------------------- | ------------------------------------------------------------------------------- |
| The wording was added                   | Remembered “scallion”.                                                          |
| It was already on this ingredient       | “scallion” was already remembered.                                              |
| It already points to another ingredient | “scallion” was not remembered, because it already points to another ingredient. |
| Nothing to remember                     | Nothing.                                                                        |

When other lines were matched too, the first sentence counts them: "Matched this and 14 other lines to salt." or "Matched this and 1 other line to salt." "New ingredient" says "Added salt and matched this and 14 other lines to it."

A fixed line leaves the list at once, and its form goes with it. So a success message shows above the list, and stays until the next action. An error stays next to its form.

### New ingredient

Use this when no known ingredient fits. Enter a name, a food group, and how long it keeps. The name is lowercase and singular. It starts as the item the parser read. The food group starts as "Other". How long it keeps starts as "Keeps for weeks". These are neutral choices. They claim nothing.

This calls `create_ingredient_for_line`. In one transaction it creates the ingredient and fixes the line, as for "Match to ingredient", other lines with the same wording included. The record is `new_ingredient`. If the name already existed, the record is `matched_ingredient`. If any step fails, no ingredient is left behind.

If the name already exists as an ingredient or an alias, nothing new is created. The line is matched to the one that exists. So it is safe to try again.

### One recipe

"See it in To fix" on a recipe's partial-import notice goes to `/recipes/to-fix?only=<recipe id>`. The list then shows only that recipe's flagged lines and open items, with a "Show all" link. New ingredients and recently resolved items are left out. Other links to the tab (`toFixHref`) show the whole list. The Paprika and Instagram summaries still go to the whole list until #378 gives each import a run id.

### Sharing the fixes

Issue: #462. When the Fix line sheet saves a flagged line and that was the last thing to fix in the recipe (no flagged line and no open To fix item is left), a small sheet asks "Share these fixes to help improve imports?" with an optional notes box, **Share** and **Not now**. Share sends an `import_fixes` report (see [Feedback](feedback.md#import-reports)), with the source and the line fixes built on the server. The check is made by the save action (`lib/feedback/share-offer.ts`), which returns `shareRecipeId`. The prompt lives above the To fix list (`components/share-fixes.tsx`), so it stays when the fixed line leaves the list. It also works from the recipe page. Closing the sheet counts as Not now. After Share or Not now it does not ask again for that recipe in the same browser (local storage). It is not offered for a recipe set to stay out of shared test data. The other To fix actions ("Looks right", the match forms) do not offer it yet.

### Report this import

A failed import item, and a recipe with a source, have a "Report this import" button in the list. The Paprika and Instagram summaries have "Report these failed imports" when some failed. See [Feedback](feedback.md#import-reports).

### Fix line

One sheet fixes one line. It is a bottom sheet on a phone and a dialog on a wide screen (`components/ui/sheet.tsx`, a modal `<dialog>`). It opens from "Fix line" on a To fix item, from "Fix line" under the recipe page's "Check" control, from the flag links on the recipe page, and from "Fix a line" in the recipe editor (see [Recipes](recipes.md#fix-a-line-in-the-editor)).

From the top:

- **From the recipe.** The line as the recipe first had it, read only, drawn as text. For a line the sheet has fixed before, it is the text from the earliest `parse_corrections` record of that line.
- **Amount.** One field: `2`, `1 1/2`, or a range such as `3-4`.
- **Unit.** The units from the core unit table, plus "No unit". A key with a different display word shows both, such as "can (tin)".
- **This line is** (stored lines only, not the editor). Ingredient (the default), Section heading, or Not an ingredient (#519). The last two hide the amount, unit, ingredient, and note, and Save makes the change: see [Text lines](#not-an-ingredient-text-lines) and the heading rule below.
- **Ingredient name.** Up to six pills of likely catalog matches (the current match first), found from the words of the line. Under them the labelled name box is always shown (there is no "Other…" pill). Help text: "Pick a match above, or type a name. A new name is added to your ingredients." The field searches the catalog as you type.
- **Note.** Preparation and size, such as "drained".
- **How you buy it.** The buy-as kind of #304. It is shown for a stored line and left out in the editor, where the editor's own "How you buy it" list sits below the ingredients.
- **Will read as.** The line rebuilt from the fields with `buildLineText` in `packages/core`, live as you change a field. It shows "Check the fields above." while a field is not valid.

**A name that is not in the catalog.** Save does not refuse it. The sheet asks "Add “X” to your ingredients?" with the food group, how long it keeps, and how you buy it (the rules of "New ingredient", `createIngredientAction`, plus the buy-as kind). "Add and save" adds the entry (an insert into `canonical_ingredients`, which admins and editors may do) and saves the line with it; "Back" returns to the fields. If the same name was added a moment ago, that entry is used.

**Section heading.** The line's text is written as a heading line ("Sauce:", the parser's own section header form, or kept as it is when the parser already reads it as one) and the recipe is saved through the editor's save, so the lines after it fall under that section until the next heading. The line is then no row: it is the section name of the lines after it. A text the parser cannot read back as a heading, or over 60 characters, is refused with a pointer to "Not an ingredient".

Actions: **Save**, **Split into two lines** (two text fields, first guess from "and", each read again), and **Cancel**.

**The rewrite rule.** On Save, the stored `original_text` is rebuilt from the fields (what "Will read as" showed), and the fields are stored as the reading. `fix_ingredient_line` updates the amount, unit, note, and ingredient, clears the flag, sets `fixed_at`, and records `fixed_reading` with the text the line had before. Then the line's text and `item` (and the buy-as kind, once its current value has loaded) are written. So the text and the reading agree, the line is kept by later recipe saves (the text is the key, see [Recipes](recipes.md#how-saving-works)), and the parser reads the new text back as the same fields. If the second step fails the reading is still saved and the sheet says so; saving again finishes it. No migration was needed: editors can already update their lines.

**Split.** The recipe is saved through the editor's own save (`save_recipe`) with the line replaced by the two texts, in the same section. Both lines are read again. The recipe counts as reviewed, as for any editor save, and the rewritten line is recorded as `line_edited`. The person stays on the same page.

The sheet is `app/(app)/corrections/fix-line-sheet.tsx`. The server actions are in `app/(app)/corrections/sheet-actions.ts`, and the pure rules (amount reading, preview, pills, split) in `lib/corrections/line-sheet.ts`.

### Not an ingredient (text lines)

Issues #515 and #519. Some lines of an imported recipe are not ingredients: steps, headers, "1X 2X 3X" scaling buttons, calorie lines, credits. A person or Claude can mark one as **not an ingredient**. It is not deleted: the line stays on the recipe as plain text.

- **State.** `recipe_ingredients.kind` is `ingredient` (the default) or `text`. A check constraint (`recipe_ingredients_text_line_plain`) holds that a text line has no flag (`needs_review` false), no ingredient, and no item, so To fix, New ingredients, "Match again", and the catalog's usage count leave it out without further rules. "Match again" also reads only `kind = 'ingredient'` lines, and the grocery review loads only those, so a text line is never bought.
- **Where to mark it.** "Not an ingredient" on a To fix item; "This line is" in the Fix line sheet (any stored ingredient line, not only a flagged one: `mark_lines_not_ingredient(line_ids, corrections, only_to_fix => false)`); and the connector's `mark_not_ingredient`, which accepts To fix lines only. Each mark records a `reported_wrong` [correction](corrections.md) with the line's text, which is [never exported](corrections.md#marked-lines-are-never-exported). So after the undo, "Match again" and an editor save keep the line flagged, as for any reported line.
- **On the recipe page.** A text line shows as plain text, with no amount scaling, no buy-as marker, and no fix control, and a **Make it an ingredient** button (44 px). That calls `make_line_ingredient(line_id, line_item)`: the line becomes an ingredient again, is flagged, and goes back to To fix (not New ingredients), with its item set from the parser. It keeps the amount, unit, and note it had.
- **Editor saves.** `save_recipe` keeps a text line a text line: a new line with the same text and occurrence as an old text line stays text, whatever the editor sent. If the line's text is edited, it is a new line and an ingredient again.
- **Missing ingredients.** `recipe_list.missing_ingredients` leaves text lines out, so a recipe made only of text lines is missing ingredients. `needs_review` does not: such a recipe, with steps and no flag, is listed in "Recipes with no ingredients or method" but is not in the badge count and has no list marker.

### What an editor save does to To fix

Issue: #340. Saving a recipe in the editor does not clear To fix by itself. The rules are in [Recipes](recipes.md#how-saving-works):

- **Flagged lines.** The list is a view of the lines, so it follows the lines. The save reads every line again, except a line a person fixed whose text is unchanged (it keeps its fix and stays out of the list). A line you edited so that it now reads cleanly, and matches the catalog, leaves the list. The editor works out `needs_review` again for a line that was not fixed, even when its text is unchanged. So a line whose wording has since become an alias now matches and leaves the list. A line whose new reading is still unsure or unmatched stays flagged. Saving only marks the recipe as reviewed (`reviewed_at`); a review does not clear a flag. A line reported wrong stays flagged while its text is unchanged; if the text changes, the new reading decides.
- **New ingredients.** The same: a line whose new reading matches the catalog after the save leaves, and one that does not stays.
- **Other items** (failed imports, "Recipe is missing something"). A save does not touch them. They point at the recipe, not a line, so someone presses Resolve. The one exception is the missing-parts list below, which is also a view: it clears when the recipe has ingredients and steps.
- **Lines you rewrite in the editor.** The editor's "Fix a line" uses the same sheet, and the save records the rewritten line as `line_edited`.
- To fix one line without the rest of the editor, use "Fix line" here: it saves only that line, clears its flag, and needs no review of the whole recipe.

### Report wrong reading

A flag cannot catch every mistake. On a recipe page, open "Check" on a line with no flag, then open "Report wrong reading". It records `reported_wrong` and flags the line, so it shows up here. The page confirms and offers "Fix it now", which opens the sheet in place.

### Imported again; replace? (`import_again`)

Issue #359, #432. A share of a page that is already saved as an edited recipe files this item, with Replace and Keep mine. For an edited recipe the share waits for a page read: it fetches the page once to fingerprint it before it answers.

- **Keep mine** resolves the item and records `detail.resolution = 'kept'`. Replace and a plain Resolve do not.
- **The fingerprint** is a SHA-256 of the recipe fields read from the page (title, source name, servings, active time, steps, ingredient text), stored in `detail.page_hash`. A later share of the same address files a new item only when its fingerprint differs from the one on the most recent item resolved with Keep mine. With no fingerprint (page unreadable, a preview only, or an older item) it files an item as before.
- **When nothing is filed** because of Keep mine, the iPhone notice says the recipe is already saved, not "Replace or keep it in To fix".

### Resolve (other items)

This marks the item as resolved. It records who and when. The item leaves the open list and the count on the tab drops. It stays in "Recently resolved".

### Reopen (resolved items)

Each item in "Recently resolved" has a "Reopen" button. It clears who resolved it and when. The item goes back to the open list, and the count on the tab goes up.

## Fix with Claude

Issue: #467 (part of #27). A "Fix with Claude" button sits under the "To fix" heading and, on a recipe that has lines in `lines_to_fix`, under the quick actions. It uses the owner's Claude subscription, through the Beryl connector. The app makes no AI call and sends no recipe text.

- **"Fix with Claude" is a link that opens Claude with a fixed prompt filled in** (`https://claude.ai/new?q=<encoded prompt>`). A "Copy prompt" button beside it is the second way: it shows "Copied. Paste it into Claude." If the clipboard is not available, the prompt shows in a box to copy by hand. The prompt tells Claude to use the Beryl connector, read the open lines with `get_fix_queue` (all of them, or one recipe's), propose an amount, unit, ingredient, and note for each, show a table, and save with `fix_lines` only when the person says OK. The builder is `apps/web/lib/fix-with-claude/prompt.ts`; the button is `components/fix-with-claude/`.
- **The prefill link works on an iPhone.** The owner tried `https://claude.ai/new?q=hello` on 29 Nov 2026 and Claude opened with the text filled in. `PREFILL_LINK_ENABLED` in `prompt.ts` is on; set it to false to open a blank chat instead.
- **The lines are the ones in To fix** (`lines_to_fix`): new wordings stay in "New ingredients", and a line that was fixed or never flagged is refused. Saved lines leave the list the same way as after the Fix line sheet.
- **More than readings.** The prompt is unchanged. The descriptions of `get_fix_queue` and the write tools tell Claude it may mark steps and headers as not an ingredient (`mark_not_ingredient`), split a line that holds several ingredients (`split_lines`), and add a catalog ingredient when none fits (`create_ingredients`), each only after the person says OK. See [Connector](connector.md#clear-the-rest-of-to-fix-515).
- **Same rules as the sheet.** `fix_lines` checks the amount, unit, ingredient, and note with the sheet's rules, rebuilds the line text and item, records a `fixed_reading` correction with the first reading from the current parser, and clears the flag. A test in `apps/web/lib/corrections/connector-parity.test.ts` compares the two. It does not create catalog ingredients itself: a name must already be in the catalog (name or alias), so Claude calls `create_ingredients` first.
- **Needs the connector.** The person must have added Beryl in Claude (see [Connector](connector.md#add-the-connector-in-claude-owner)).

## The tab and its count

The count is on the Recipes tab in the main bar, and on the To fix sub tab inside it. The Import tab has none: the list it once showed now lives under Recipes (#357). See [Navigation](navigation.md) for how the tabs work. The tabs are for admins and editors. Each shows a small count: recipes that need a check (a flagged line or a missing part), plus open items. A recipe counts once, whatever its lines. The new wordings themselves are not counted, only the recipes that use them (see [One rule for the marker and the badge](#one-rule-for-the-marker-and-the-badge)). There is no count when it is zero. The count has hidden text for screen readers, such as "3 items". It is not shown by colour alone.

The count loads behind `Suspense`, so it never holds up a page. It is in the shared layout, so it does not load again when you change tabs. An action that changes the count, such as saving or deleting a recipe, a failed import, or fixing a line, refreshes the layout. The count then updates. If the query fails, the tab shows no count and the page still loads.

## How other features add items

Call `recordAttentionItem` from `apps/web/lib/attention`. It runs on the server.

```ts
import { recordAttentionItem } from '../../lib/attention';

const result = await recordAttentionItem({
  kind: 'import_failed',
  summary: 'The page had no recipe on it.',
  detail: { link: 'https://example.com/recipe', batch: 'b-12' },
  recipeId: null,
});
```

- `kind` is one of `import_failed`, `recipe_incomplete`, `grocery_unmapped`, `other`, or `import_again` (a shared page that is already saved as an edited recipe: Replace or Keep mine).
- `summary` is one short sentence in plain words. Up to 300 characters. Longer text is shortened, not refused.
- `detail` is an object with the source details. Put in what a person needs to understand the problem. Never put in secrets or tokens. Every admin and editor can read it.
- `recipeId` is optional. The item is deleted when the recipe is deleted.

Check before you record when the same problem can come back. A failed import records an item only when the page had no recipe data or the site answered with an error status (`shouldRecordImportFailure` in `apps/web/lib/recipes/import/attention.ts`). A mistyped address, a timeout, or a blocked link adds nothing, because the person saw the error on the form. It also skips an address that already has an open item: `hasOpenImportFailure(url)` looks for an open `import_failed` row with the same `detail->>url`. Importing the same recipe-less page twice adds one item.

It returns `{ ok: true, id }` or `{ ok: false, message }`. It never throws. Still show your own error when something fails. Do not rely on the list alone.

It acts as the signed-in user. A server job with no user, such as a sync, cannot insert directly. The secret key has no right on this table. Give the job a `security definer` function that checks its caller, and grant `execute` on it to `service_role`.

`getAttentionSummary()` from the same place returns the counts. It returns `null` if the query fails.

## Database

The migration is `20261115070000_needs_attention.sql`. `20261116220000_new_ingredient_wordings.sql` adds the two views for the lists and the fourth count. `20261116230000_match_name_wording.sql` matches the other lines when the wording is the ingredient's name. The correction functions are in `20261115080000_parse_corrections.sql` and `20261115120000_corrections_gaps.sql`.

| Object                         | What it is                                                                               |
| ------------------------------ | ---------------------------------------------------------------------------------------- |
| `attention_kind`               | Enum: `import_failed`, `recipe_incomplete`, `grocery_unmapped`, `other`, `import_again`. |
| `attention_items`              | One row for each problem that is not a flagged line.                                     |
| `resolve_ingredient_line()`    | Points a line at an ingredient. Runs as the caller.                                      |
| `match_ingredient_line()`      | "Match to ingredient" and its record in one step. See `corrections.md`.                  |
| `create_ingredient_for_line()` | "New ingredient" and its record in one step. See `corrections.md`.                       |
| `fix_ingredient_line()`        | Corrects a line and records it in one step. See `corrections.md`.                        |
| `record_line_correction()`     | Records a correction. Also sets or clears the flag for two kinds.                        |
| `attention_summary`            | A view with one row of counts. Runs with the caller's rights.                            |
| `lines_to_fix`                 | A view of the flagged lines to check. Runs with the caller's rights.                     |
| `unmatched_wordings`           | A view of new wordings and their counts. Runs with the caller's rights.                  |

Access:

| Object                    | admin  | editor | Signed in, no row | anon   |
| ------------------------- | ------ | ------ | ----------------- | ------ |
| `attention_items`         | All    | All    | None              | Denied |
| `attention_summary`       | Counts | Counts | Zeros             | Denied |
| `lines_to_fix`            | All    | All    | None              | Denied |
| `unmatched_wordings`      | All    | All    | None              | Denied |
| `resolve_ingredient_line` | Yes    | Yes    | Refused           | Denied |

"None" and "Zeros" mean row-level security hides the data. "Refused" means the function raises `ingredient line not found`, the same as for a line that does not exist. "Denied" means the role has no privilege at all.

Notes on `attention_items`:

- Signed-in users cannot write `id`, `created_by`, `kind` after the insert, or the timestamps. `created_by` is always the caller.
- A new item starts open. Insert cannot set `resolved_at` or `resolved_by`.
- `resolved_by` can only be set together with `resolved_at`.
- `detail` must be a JSON object. `summary` must not be blank and has at most 300 characters.
- The secret key (`service_role`) has no right on the table. No API role can truncate.

## Linking to a recipe's lines

A recipe page links to that recipe's flagged lines with `/recipes/to-fix?recipe=<id>#recipe-<id>`. The `recipe` value pins that recipe first in the list, even past the 10 shown. The page checks that the value is an id and ignores anything else.

## Not done yet

- Calling `recordAttentionItem` from the sync code. The import code already does this.
- A short summary in the Shortcut endpoints, such as "saved, 2 lines need review".
- The count in the agent's planning context.
- Fixing many lines at once, other than by wording.
