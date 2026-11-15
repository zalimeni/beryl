# Parsing corrections

This page explains how Beryl records the fixes people make to ingredient lines. Every fix is a test case for the parser. We keep the line, what the parser read, and what the person changed it to.

Issue: #84. The code is in `apps/web/app/(app)/corrections/`, `apps/web/lib/corrections/`, and `packages/core/src/ingredients/` (`version.ts`, `reading.ts`). The migration is `20261115080000_parse_corrections.sql`.

A weekly workflow exports the shareable records as test fixtures and opens a pull request. See [Corrections export](corrections-export.md). Until the owner sets up its login, the records only sit in the database.

## Who can use it

Admins and editors only. The groceries role, signed-in people who are not members, and signed-out visitors get nothing. Row-level security enforces this. The pages only decide what to show.

## What is recorded, and when

Each row of `parse_corrections` holds:

| Column                 | What it holds                                                                             |
| ---------------------- | ----------------------------------------------------------------------------------------- |
| `original_text`        | The line as written. The database copies it from the line. A browser cannot choose it.    |
| `parser_version`       | `PARSER_VERSION` when the line was read. See [The parser version](#the-parser-version).   |
| `parsed`               | What the parser read: amount, upper amount, unit, item, note, package size, flag reasons. |
| `corrected`            | The corrected reading, with the ingredient's name (never its id). Empty for a report.     |
| `kind`                 | What the person did. See the table below.                                                 |
| `flag_reasons`         | The flag reasons the line had at the time. Empty for a line with no flag.                 |
| `recipe_id`            | The recipe, while it exists. It is empty after the recipe is deleted.                     |
| `recipe_ingredient_id` | The line, while it exists. A recipe save replaces every line, so this is often empty.     |
| `created_by`           | The person who made the correction. Always the signed-in user.                            |
| `created_at`           | When.                                                                                     |
| `exportable`           | Whether this record may be shared. See [The privacy checkbox](#the-privacy-checkbox).     |

A record stands alone. It keeps its text and readings after its line or recipe is gone.

| Kind                 | When it is recorded                                                                    |
| -------------------- | -------------------------------------------------------------------------------------- |
| `confirmed_right`    | You press "Looks right". The flag was a false alarm.                                   |
| `matched_ingredient` | You use "Match to ingredient", or "New ingredient" with a name that already existed.   |
| `new_ingredient`     | You use "New ingredient" and a new ingredient is made.                                 |
| `fixed_reading`      | You save the "Fix reading" form.                                                       |
| `reported_wrong`     | You use "Report wrong reading" on a line that had no flag.                             |
| `line_edited`        | Reserved. The recipe editor does not record it yet. See [Not done yet](#not-done-yet). |

The append-only rule: the app and the API can add records and read them. They cannot change or delete a record. The secret key can also delete, for housekeeping. No role can truncate the table.

### How the first reading is made

The server re-parses the line's stored `original_text` with the current parser. It never uses a reading sent by the browser. So a crafted request cannot plant a false test case.

The corrected reading is built by the database from the line as it is after the change: amount, upper amount, unit, note, and the ingredient's name. A browser cannot choose it either.

## The actions

All of these are in the "To fix" section of the Import page. "Fix reading" and "Report wrong reading" are also on the recipe page.

- **Looks right.** Calls `record_line_correction` with `confirmed_right`. The same call clears the flag, so the record and the flag change together.
- **Match to ingredient** and **New ingredient.** First `resolve_ingredient_line` fixes the line, as before. Then `record_line_correction` records the correction. These are two calls. If the second fails, the line stays fixed and the failure is logged by code. We accept this, because the fix is what the person asked for.
- **Fix reading.** Calls `fix_ingredient_line`. In one transaction it updates the amount, upper amount, unit, note, and ingredient, clears the flag, and records `fixed_reading`. If the database rejects a value, nothing changes and nothing is recorded.
- **Report wrong reading.** Calls `record_line_correction` with `reported_wrong`. The same call sets the flag, so the line shows up in "To fix". The app then confirms and links to the fix.

### Fix reading

The form has five fields. It starts with the stored values.

| Field        | Rule                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------- |
| Amount       | A positive number, such as `2`, `1.5`, or `1/2`. Empty means no amount.                     |
| Upper amount | For a range. It needs an amount, and it must not be below it. Equal ends become one amount. |
| Unit         | One of the units in the core unit table, or "None".                                         |
| Ingredient   | A name or alias from the ingredient list. Empty means no match.                             |
| Note         | At most 300 characters.                                                                     |

A bad field shows a short message next to it. Everything you typed stays. The button shows "Saving…" and cannot be pressed twice.

### Report wrong reading

The worst errors are the ones no flag catches. On the recipe page, each line has a small "Check" control. It opens a panel with "Fix reading" and, for a line with no flag, "Report wrong reading". The report is inside two disclosures and its button says "Report this line", so a stray tap cannot report a line.

## The privacy checkbox

The recipe editor has a checkbox: "Keep this recipe's lines out of shared test data". It is off by default. It sets `recipes.exclude_from_fixtures`.

- A record gets `exportable` when it is made. The value is the opposite of the recipe's checkbox. A trigger sets it. A browser cannot.
- When the checkbox is turned on, a trigger on `recipes` sets `exportable` to false on every record of that recipe, old and new.
- When it is turned off, the records become exportable again.
- When a recipe is deleted, its records keep the `exportable` value they had. A record with no recipe cannot be checked, so the stored value decides.
- Saving a recipe without the key leaves the stored value alone.

## The export view

`fixture_export_lines` is the only thing a later export step may read. It has these columns and no others:

`original_text`, `parsed`, `corrected`, `kind`, `parser_version`, `flag_reasons`, and `created_on` (the UTC date, with no time).

It has no ids, no person, no recipe, and no title. It shows only rows where `exportable` is true.

`created_on` comes from a generated column of the same name on `parse_corrections` (migration `20261115090000_fixture_export_login.sql`). So the export login never needs the full `created_at` time. A partial index on it serves "rows since a date".

No API role may read the view. Only the export login, `fixture_export`, can. See [Corrections export](corrections-export.md#the-export-login). Admins and editors read the base table, `parse_corrections`.

## Access

| Object                   | admin     | editor    | groceries | Signed in, no row | anon   | secret key        | `fixture_export`              |
| ------------------------ | --------- | --------- | --------- | ----------------- | ------ | ----------------- | ----------------------------- |
| `parse_corrections`      | Read, add | Read, add | None      | None              | Denied | Read, add, delete | Some columns, exportable rows |
| `fix_ingredient_line`    | Yes       | Yes       | Refused   | Refused           | Denied | Denied            | Denied                        |
| `record_line_correction` | Yes       | Yes       | Refused   | Refused           | Denied | Denied            | Denied                        |
| `fixture_export_lines`   | Denied    | Denied    | Denied    | Denied            | Denied | Denied            | Read                          |

"None" means row-level security hides the rows. "Refused" means the function raises `ingredient line not found`. "Denied" means the role has no privilege.

Browsers cannot write `id`, `created_by`, `created_at`, `exportable`, `original_text`, or `recipe_id`.

## The parser version

`PARSER_VERSION` is exported from `@beryl/core`. It is a plain string, such as `"2"`.

**The rule: raise it in any change that alters parse output or the flag rule.** That covers the parser, the unit table, the word lists, and `flagReasons`. A refactor that cannot change any output does not need a new version.

Why: a test case is only useful beside the parser that got it wrong.

A test (`version.test.ts`) enforces the rule. It parses a small frozen sample and hashes the readings. The hash is stored in the test, next to the version. If the output changes and the version does not, the test fails and says what to do. To fix it:

1. Raise `PARSER_VERSION` in `version.ts`.
2. Copy the new version and hash into `STORED` in `version.test.ts`.

## Not done yet

- Recording `line_edited` when the recipe editor rewrites a line. Saving replaces every line, so the editor would need to compare old and new lines first. The kind exists in the database.
- Making "Match to ingredient" and "New ingredient" one transaction with their record.
- Generated database types. The new tables use hand-written types for now.
