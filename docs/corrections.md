# Parsing corrections

This page explains how Beryl records the fixes people make to ingredient lines. Every fix is a test case for the parser. We keep the line, what the parser read, and what the person changed it to.

Issues: #84, #95, #121, #171. The code is in `apps/web/app/(app)/corrections/`, `apps/web/lib/corrections/`, and `packages/core/src/ingredients/` (`version.ts`, `reading.ts`). The migrations are `20261115080000_parse_corrections.sql`, `20261115120000_corrections_gaps.sql`, `20261116190000_keep_line_fixes.sql`, and `20261116200000_keep_reported_lines_flagged.sql`.

A weekly workflow exports the shareable records as test fixtures and opens a pull request. See [Corrections export](corrections-export.md). Until the owner sets up its login, the records only sit in the database.

## Who can use it

Admins and editors only. Signed-in people who are not members, and signed-out visitors, get nothing. Row-level security enforces this. The pages only decide what to show.

## What is recorded, and when

Each row of `parse_corrections` holds:

| Column                 | What it holds                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------------ |
| `original_text`        | The line as written. The database copies it from the line. A browser cannot choose it.           |
| `parser_version`       | `PARSER_VERSION` when the line was read. See [The parser version](#the-parser-version).          |
| `parsed`               | What the parser read: amount, upper amount, unit, item, note, package size, flag reasons.        |
| `corrected`            | The corrected reading, with the ingredient's name (never its id). Empty for a report or an edit. |
| `kind`                 | What the person did. See the table below.                                                        |
| `flag_reasons`         | The flag reasons the line had at the time. Empty for a line with no flag.                        |
| `recipe_id`            | The recipe, while it exists. It is empty after the recipe is deleted.                            |
| `recipe_ingredient_id` | The line, while it exists. A recipe save gives every line a new id, so this is often empty.      |
| `created_by`           | The person who made the correction. Always the signed-in user.                                   |
| `created_at`           | When.                                                                                            |
| `exportable`           | Whether this record may be shared. See [The privacy checkbox](#the-privacy-checkbox).            |

A record stands alone. It keeps its text and readings after its line or recipe is gone.

A recipe save keeps the reading of a fixed line whose text is unchanged. See [The `save_recipe` function](recipes.md#the-save_recipe-function). But it still deletes every line and inserts new ones, so each line gets a new id. A record keeps its text, readings, and recipe, and its `recipe_ingredient_id` becomes empty.

| Kind                 | When it is recorded                                                                                                                      |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `confirmed_right`    | You press "Looks right". The flag was a false alarm.                                                                                     |
| `matched_ingredient` | You use "Match to ingredient", or "New ingredient" with a name that already existed.                                                     |
| `new_ingredient`     | You use "New ingredient" and a new ingredient is made.                                                                                   |
| `fixed_reading`      | You save the Fix line sheet.                                                                                                             |
| `reported_wrong`     | You use "Report wrong reading" on a line that had no flag, or you mark a line "Not an ingredient" (in the app or through the connector). |
| `line_edited`        | You save the recipe editor after rewriting a line's text (see [Edited lines](#edited-lines)), or the connector splits a line.            |

The append-only rule: the app and the API can add records and read them. They cannot change or delete a record. The secret key has no right on the table. No role can truncate it.

### How the first reading is made

The server re-parses the line's stored `original_text` with the current parser. It never uses a reading sent by the browser. So a crafted request cannot plant a false test case.

The corrected reading is built by the database from the line as it is after the change: amount, upper amount, unit, note, and the ingredient's name. A browser cannot choose it either.

## The actions

All of these are in the To fix sub tab of Recipes. "Fix line" and "Report wrong reading" are also on the recipe page.

- **Looks right.** Calls `record_line_correction` with `confirmed_right`. The same call clears the flag, so the record and the flag change together.
- **Match to ingredient.** Calls `match_ingredient_line`. In one transaction it points the line at the ingredient, clears the flag, records `matched_ingredient`, and remembers the wording if asked. If any step fails, nothing changes. It returns `{"alias": ..., "also_matched": ...}`. `alias` says what happened to the wording: `none`, `added`, `kept` (already on this ingredient), or `taken` (already on another ingredient, so left alone). When it is `added` or `kept`, or when the wording is the ingredient's own name (`alias` is `none`), the same call also matches the other unmatched, unfixed lines with that item, and `also_matched` counts them. It matches none when the wording is the name of another ingredient. Those lines are matched by the system: they get no record and no `fixed_at`. See [Needs attention](needs-attention.md#other-lines-with-the-same-wording).
- **New ingredient.** Calls `create_ingredient_for_line`. In one transaction it finds the ingredient by name or alias, or creates it, then does what `match_ingredient_line` does. It returns `ingredient_id`, `name`, `created`, `alias`, and `also_matched`. The record is `new_ingredient` when it was created and `matched_ingredient` when it existed. If any step fails, no ingredient is left behind.
- **Fix line.** Calls `fix_ingredient_line`. In one transaction it updates the amount, upper amount, unit, note, and ingredient, clears the flag, and records `fixed_reading`. If the database rejects a value, nothing changes and nothing is recorded. The app then rewrites the line's text from the fields (see [Fix line](needs-attention.md#fix-line)). The record keeps the text the line had before.
- **Not an ingredient.** Calls `mark_lines_not_ingredient`. In one transaction it records `reported_wrong` for the line and makes it a [text line](needs-attention.md#not-an-ingredient-text-lines).
- **Split, through the connector.** `split_ingredient_lines` records `line_edited` for the old line, then replaces it by its parts.
- **Report wrong reading.** Calls `record_line_correction` with `reported_wrong`. The same call sets the flag and clears `fixed_at`, so the line shows up in "To fix". The app then confirms and links to the fix. A later save reads the line again but keeps the flag, as long as its text is unchanged and the report is its latest correction.

### Fix line fields

The sheet has these fields (the amount field holds the amount and the upper amount). It starts with the stored values.

| Field        | Rule                                                                                                       |
| ------------ | ---------------------------------------------------------------------------------------------------------- |
| Amount       | A positive number, such as `2`, `1.5`, `1 1/2`, or `1/2`, or a range such as `3-4`. Empty means no amount. |
| Upper amount | For a range. It needs an amount, and it must not be below it. Equal ends become one amount.                |
| Unit         | One of the units in the core unit table, or "None".                                                        |
| Ingredient   | A name or alias from the ingredient list. Empty means no match.                                            |
| Note         | At most 300 characters.                                                                                    |

A bad field shows a short message next to it. Everything you typed stays. The preview "Will read as" shows the line the fields give. The button shows "Saving…" and cannot be pressed twice.

### Report wrong reading

The worst errors are the ones no flag catches. On the recipe page, each line has a small "Check" control. It opens a panel with "Fix line" and, for a line with no flag, "Report wrong reading". The report is inside two disclosures and its button says "Report this line", so a stray tap cannot report a line.

### Edited lines

A recipe save deletes every line and inserts new ones. So before an update, the server reads the stored lines and compares their text with the new lines (`lib/corrections/line-edits.ts`). It lines them up by the longest run of unchanged lines. Between two unchanged lines, an old line that is gone pairs with a new line that was added, in order. Each pair is one rewritten line. A line that was only removed, added, or moved is not an edit. Spacing alone is not an edit.

When there are rewritten lines, the save calls `save_recipe_recording_edits` instead of `save_recipe`. In one transaction it records each rewritten line as `line_edited`, then calls `save_recipe`. If the save fails, nothing is recorded. If a record fails, nothing is saved.

The record holds the old text and what the current parser reads from it. It has no corrected reading. The record is made while the old line still exists, so the insert trigger copies the old text and the privacy switch from it, as for every kind. If the same save turns the privacy switch on or off, the trigger on `recipes` updates the record in the same transaction.

The database skips an edit, with no error, when its line is gone, belongs to another recipe, has other text now (another save came first), or when the new lines still hold its text. The save goes ahead.

A new recipe and a Paprika import have no old lines, so they call `save_recipe` as before. `save_recipe` keeps the readings of fixed lines and the flags of reported lines whose text is unchanged. See [recipes.md](recipes.md#the-save_recipe-function).

## The privacy checkbox

The recipe editor has a checkbox: "Keep this recipe's lines out of shared test data". It is off by default. It sets `recipes.exclude_from_fixtures`.

- A record gets `exportable` when it is made. The value is the opposite of the recipe's checkbox. A trigger sets it. A browser cannot.
- When the checkbox is turned on, a trigger on `recipes` sets `exportable` to false on every record of that recipe, old and new.
- When it is turned off, the records become exportable again.
- When a recipe is deleted, its records keep the `exportable` value they had. A record with no recipe cannot be checked, so the stored value decides.
- Saving a recipe without the key leaves the stored value alone.

## Marked lines are never exported

A line marked "not an ingredient" can be a credit that names a person. So none of its corrections is exported, whatever the recipe's checkbox says.

- `parse_corrections.never_export` marks such a record. Triggers set it, and keep `exportable` false while it is true. No API role can set or clear it.
- It covers the record of the mark, earlier records of that line (also those a save unlinked, matched by recipe and text), and records made while the line is text.
- It stays when the line becomes an ingredient again. Records made after that are exportable as usual.
- [Shared import fixes](corrections-export.md#shared-import-fixes) with the same recipe and text are left out too.
- A line that an export already took before it was marked stays in the repo. Remove it by hand in a pull request.

## The export view

`fixture_export_lines` is the only thing a later export step may read. It has these columns and no others:

`original_text`, `parsed`, `corrected`, `kind`, `parser_version`, `flag_reasons`, and `created_on` (the UTC date, with no time).

It has no ids, no person, no recipe, and no title. It shows only rows where `exportable` is true.

`created_on` comes from a generated column of the same name on `parse_corrections` (migration `20261115090000_fixture_export_login.sql`). So the export login never needs the full `created_at` time. A partial index on it serves "rows since a date".

No API role may read the view. Only the export login, `fixture_export`, can. See [Corrections export](corrections-export.md#the-export-login). Admins and editors read the base table, `parse_corrections`.

## Access

| Object                        | admin     | editor    | Signed in, no row | anon   | secret key | `fixture_export`              |
| ----------------------------- | --------- | --------- | ----------------- | ------ | ---------- | ----------------------------- |
| `parse_corrections`           | Read, add | Read, add | None              | Denied | Denied     | Some columns, exportable rows |
| `fix_ingredient_line`         | Yes       | Yes       | Refused           | Denied | Denied     | Denied                        |
| `record_line_correction`      | Yes       | Yes       | Refused           | Denied | Denied     | Denied                        |
| `match_ingredient_line`       | Yes       | Yes       | Refused           | Denied | Denied     | Denied                        |
| `create_ingredient_for_line`  | Yes       | Yes       | Denied (RLS)      | Denied | Denied     | Denied                        |
| `save_recipe_recording_edits` | Yes       | Yes       | Refused           | Denied | Denied     | Denied                        |
| `fixture_export_lines`        | Denied    | Denied    | Denied            | Denied | Denied     | Read                          |

"None" means row-level security hides the rows. "Refused" means the function raises `ingredient line not found` (for `save_recipe_recording_edits`, `recipe not found`). "Denied (RLS)" means row-level security refuses the new ingredient. "Denied" means the role has no privilege.

Browsers cannot write `id`, `created_by`, `created_at`, `exportable`, `original_text`, or `recipe_id`.

## The parser version

`PARSER_VERSION` is exported from `@beryl/core`. It is a plain string, such as `"2"`.

**The rule: raise it in any change that alters parse output or the flag rule.** That covers the parser, the unit table, the word lists, and `flagReasons`. A refactor that cannot change any output does not need a new version.

Why: a test case is only useful beside the parser that got it wrong.

A test (`version.test.ts`) enforces the rule. It parses a small frozen sample and hashes the readings. The hash is stored in the test, next to the version. If the output changes and the version does not, the test fails and says what to do. To fix it:

1. Raise `PARSER_VERSION` in `version.ts`.
2. Copy the new version and hash into `STORED` in `version.test.ts`.

## Database types

`pnpm db:types` generates the database types from the migrations. The web app uses the generated file `apps/web/lib/supabase/database.types.ts`. The new tables use it too. Do not write database types by hand.
