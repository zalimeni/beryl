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

Tests are in `packages/db/src/feedback.test.ts`.

## Triage list

An admin opens More, then Feedback (`/settings/feedback`). The list is newest first, with filter links (All, New, Triaged, Dismissed), the sender, the page, the version, and how long ago it was sent. For each item an admin can mark it triaged, dismiss it, mark it new again, and save the issue number made from it. An editor who opens the page sees only the feedback they sent. The list shows the newest 50 items.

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
