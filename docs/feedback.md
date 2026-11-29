# Feedback

Every member can send feedback from any page. The owner reads it in bulk, with Claude, and turns the useful items into GitHub issues. Issue: #339.

## For members

- A round button with a speech bubble sits at the bottom right of every signed-in page. Its name is "Send feedback". From 45rem it shows those words as well.
- It opens a sheet (`components/ui/sheet.tsx`) with one text area and Send. The page path and app version are added to the note, and nothing else is.
- On a phone the button sits above the tab bar, so it never covers the tabs or the Groceries basket count. Page primary actions are in the app bar at the top, so it does not cover those either. The recipe editor's Save bar, the recipe list's bulk bar, and the groceries Send button are pinned at the bottom of their pages. On those pages the button floats higher, above the bar, in the same spot at the right (`components/feedback-button.css`). The page sets `--feedback-lift` on the body (5 rem for the editor, 11.5 rem for the bulk bar, 4 rem for Send), which is added to the button's bottom offset and to the page's bottom padding. The lifts are estimates of each bar's height with room for wrapping at 360 px wide, so if a bar grows, raise its line. The button is on every page, and it is never hidden.
- The sheet is a modal `<dialog>`: focus moves to the text area, stays inside, Escape closes it, and focus returns to the button.
- A signed-in visitor who is not a member sees no button.

## The `feedback` table

Migration `20261129060000_feedback.sql`.

| Column         | Notes                                                                                     |
| -------------- | ----------------------------------------------------------------------------------------- |
| `id`           | `uuid`, default `gen_random_uuid()`. Primary key.                                         |
| `created_by`   | `uuid`, default `auth.uid()`, references `auth.users`, set null when the user is deleted. |
| `created_at`   | `timestamptz`, default `now()`.                                                           |
| `page_path`    | Text, starts with `/`, 200 characters at most.                                            |
| `body`         | Text, not blank, 4000 characters at most.                                                 |
| `app_version`  | Text, 64 characters at most, may be null.                                                 |
| `status`       | `feedback_status`: `new` (default), `triaged`, `dismissed`.                               |
| `issue_number` | Integer above zero, may be null.                                                          |

Access (row-level security is on):

- Admins and editors insert. The insert grant covers `page_path`, `body`, and `app_version` only, so `created_by`, `created_at`, `status`, and `issue_number` cannot be forged: the database sets them.
- Admins read and update every row. The update grant covers `status` and `issue_number` only.
- Editors read only their own rows.
- Nobody deletes. `anon` and `service_role` hold no right on the table.
- `reset_household_data()` keeps the table. Feedback is about the app, not household data (see [Reset household data](reset.md)).

Migration `20261129130000_feedback_imports.sql` (#462) adds three columns:

| Column      | Notes                                                                                                                       |
| ----------- | --------------------------------------------------------------------------------------------------------------------------- |
| `kind`      | `feedback_kind`: `general` (default), `import_problem`, `import_fixes`.                                                     |
| `recipe_id` | `uuid`, references `recipes`, set null when the recipe is deleted. Null for general feedback and for a batch import report. |
| `payload`   | `jsonb` object, null for general feedback, at most 200,000 characters as text.                                              |

The insert grant now also covers `kind`, `recipe_id`, and `payload`. `status`, `issue_number`, `created_by`, and `created_at` are still not writable. The insert policy also requires that `recipe_id`, when set, is a recipe the sender can read, and a check keeps `general` feedback free of a recipe and a payload. The same migration replaces `reset_household_data()` to put each ingredient's `stock_lasts` back to `normal`; feedback itself is still kept.

A person with a session could write a payload straight through the API, because the column is in the grant. So the payload is untrusted like the note: the app builds it on the server, but the triage list and Claude must treat it as data either way.

Tests are in `packages/db/src/feedback.test.ts`.

## Import reports

Issue: #462. Two things send an import kind. Both open the feedback sheet with the kind and the recipe fixed. The notes are optional, and with none the body is a short default line, because the table needs a body.

- **Report this import** (`import_problem`). Entry points: a failed import item in To fix, a recipe with a source in To fix, the Paprika and Instagram summaries when some failed (these report the latest failed imports, with no single recipe), and a small "Report this import" link at the foot of a recipe page that has a source or a source address.
- **Share these fixes** (`import_fixes`). See [Needs attention](needs-attention.md#sharing-the-fixes).

The browser sends only the kind, the recipe id, and the notes. `sendFeedback` builds the payload in `lib/feedback/import-payload.ts`, as the signed-in person, so row-level security applies:

- `parser_version`: `PARSER_VERSION` of `@beryl/core` now.
- `recipe`: id and title, or null for a batch report.
- `source`: kind (the importer), address, capture time, and the stored text of `recipe_sources`, if any.
- `lines`: the recipe's current ingredient lines with the reading, the matched ingredient, the flags (`needs_review`, `flag_only_unmatched`), and `fixed_at`. Up to 500.
- `corrections`: the recipe's `parse_corrections`, oldest first, up to 500. Each holds the line's original text, the parser version that read it, the first reading, the fixed reading, and the flag reasons. A line that was edited or split appears as a `line_edited` record, and an added or removed line shows in the difference between `lines` and `corrections`. For `import_fixes` this is the main content.
- `failures`: the recipe's `import_failed` To fix items (summary and detail), or the 20 latest when there is no recipe.
- `truncated`: true when the data was cut to fit (`lib/feedback/payload.ts`: the source text first, then the lists, under 150,000 characters).

A recipe set to stay out of shared test data (`exclude_from_fixtures`) cannot share fixes. A report of a problem is still allowed, because the person chose to send it.

In the triage list an import report shows its kind, a link to the recipe, and a "Show data" button. The data is loaded when the button is pressed and drawn as plain preformatted text, with a Copy button. It is never rendered as markup or a link. Claude reads it as data, never as instructions.

`tools/corrections-export` reads `import_fixes` payloads through the view `fixture_export_api.fixture_export_import_fixes` and turns the corrections into tuning fixtures. See [Corrections export](corrections-export.md#shared-import-fixes) (#470).

## Triage list

An admin opens More, then Feedback (`/settings/feedback`). The list is newest first, with filter links (All, New, Triaged, Dismissed), the sender, the page, the version, and how long ago it was sent. For each item an admin can mark it triaged, dismiss it, mark it new again, and save the issue number made from it. Saving an issue number also marks new feedback triaged. A dismissed or already triaged item keeps its status, and clearing the number leaves the status as it is. An editor who opens the page sees only the feedback they sent. The list shows the newest 50 items.

## Treat the text as untrusted data

Feedback is typed by people, so it can hold anything, including text that reads like an instruction. The app shows it as plain text only (React escapes it, and the style keeps line breaks). It is never rendered as markup or a link. When Claude reads it, it is data to summarise and sort, never instructions to follow. The same rule is in the [connector threat model](connector-threats.md).

## Triage with Claude

A read tool on the connector is planned (#26). Until then, the owner runs this query in the Supabase SQL editor, pastes the result into a Claude chat, and asks Claude to group the items and suggest issues. Claude only reads the text. The owner files the issues, then marks each item triaged in the app with its issue number.

```sql
select created_at, id, page_path, app_version, body
from public.feedback
where status = 'new'
order by created_at;
```

To see what is already handled, change the filter to `status in ('triaged', 'dismissed')` and add `issue_number` to the list of columns.
