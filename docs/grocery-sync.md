# Grocery sync

This page describes how Beryl sends grocery lines to the household's iCloud Reminders list, and how it learns what happened to them. It gives the design, the contract that the iOS Shortcut uses, what Beryl stores, the device token life cycle, and how to deploy the Edge Function.

Issues: #18 (contract `v1`), #291 (design `v2`, owner decisions of 21 Nov). The build issues for `v2` are listed in [Build order](#build-order).

## Status

- **Contract `v2` is designed, not built.** This page is its specification. The sections up to [Device tokens](#device-tokens) describe `v2`.
- **Contract `v1` is deployed and legacy.** No phone uses it. It stays until {N-V1} removes it. See [Legacy: contract v1](#legacy-contract-v1).
- No part of either contract has run on a real phone. The phone spike (#124) confirms the Shortcuts details before the Shortcut is built (#19).
- Some choices are still open. Each one says "Open: see question list" and points to [Open questions](#open-questions).

## The design (v2)

1. **Beryl sends its own lines to Reminders.** A person picks recipes, checks a review list, and presses "Send to list". Beryl queues the lines. The Shortcut adds them to the household's Reminders list.
2. **Beryl knows only its own lines.** Each reminder that Beryl adds carries a marker. Items that a person adds to Reminders by hand are not Beryl's business. Beryl does not read them, store them, or compare with them.
3. **The phone filters.** The Shortcut sends back only marked reminders, so hand-added items never leave the phone. If Shortcuts cannot filter on the marker simply and reliably, the Shortcut sends every item and the server drops the unmarked ones before it writes anything.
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

| Kind       | Examples                                    | In the review step                       | Line sent                                                     |
| ---------- | ------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------- |
| `pantry`   | Salt, a jar of spice, oil, flour            | Unticked ("have it?")                    | Open: see question list (Q5). Proposed: one line, no amount.  |
| `whole`    | Milk, eggs, bread                           | Ticked. No amount.                       | One line, no amount. Skipped when an open line for it exists. |
| `measured` | Fresh herbs, meat, fish, most vegetables    | Ticked, with the amount. Amount editable | One line with the amount, for example "Coriander · 2 bunches" |
| None yet   | A new ingredient, or a line with no catalog | Under "Not sure", with a kind picker     | As the kind that the person picks                             |

- When the person picks a kind under "Not sure", Beryl saves it to the catalog ingredient for next time. Admins and editors can already update `canonical_ingredients` under RLS, so no new grant is needed.
- A line that matches no catalog ingredient has no row to save the kind to. Open: see question list (Q6).
- **Kind per recipe.** A few ingredients differ by recipe (garlic: a head or a jar; lemon juice: lemons or a bottle; stock: cubes or a carton). In the review step the person can change the kind or the amount for this send. Whether a per-recipe-line override is stored, and where a person sets it, is open: see question list (Q1).
- **Starter values.** A migration ({N-BUYAS}) sets a kind on the starter catalog rows from rules by catalog category, then a reviewed list of exceptions. See [Ingredient catalog](ingredient-catalog.md#buy-as-kinds).

## From a recipe to the list

### 1. Collect

A person opens the review step from a recipe ("Add to groceries") or from the week plan ("Add the week to groceries"). Only admins and editors can do this, because only they can read recipes.

Beryl reads the recipe lines (`recipe_ingredients`) of each chosen recipe. It skips a line when:

- the line is equipment (review reason `equipment`, or `isEquipmentItem(item)` from `packages/core/src/ingredients/equipment.ts` is true);
- the line is a section heading with no item.

### 2. Combine

`packages/core/src/groceries/combine.ts` ({N-COMBINE}) builds the draft. It is pure and table-tested.

1. **Group key.** Lines with the same catalog ingredient are one group. A line with no catalog ingredient is grouped by its normalised item text.
2. **Kind.** The group takes the kind of its catalog ingredient. With no kind, the group goes under "Not sure".
3. **Amounts.** Inside a group, Beryl adds amounts with the same unit ("1 onion" and "2 onions" give "3"). A range ("2–3 onions") counts as its upper end, because it is a shopping amount.
4. **Units.** Units convert only where the conversion is safe: the same dimension and the same ingredient. Other amounts are listed side by side: "Butter · 200 g + 2 tbsp". Which conversions count as safe before #292 is open: see question list (Q3).
5. **Count units** (cloves, bunches, tins) never convert. "2 tins + 400 g" stays as written.
6. **No amount.** A line with no quantity ("salt to taste") adds no amount. A group whose lines have no quantity has no amount.
7. **Recipes.** The group keeps the list of recipes it serves.

### 3. Compare with open Beryl lines

Beryl looks only at its own open lines (states `pending`, `claimed`, `on_list`). It never looks at hand-added items.

| Kind               | An open Beryl line exists for the same group     | Result                                                                                          |
| ------------------ | ------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| `whole`, `pantry`  | Yes, in any open state                           | Shown as "Already on the list", unticked. The recipe is added to that line.                     |
| `measured`         | Yes, `pending` (not yet taken by a phone)        | Proposed: the amounts merge into the pending line. Open: see question list (Q2).                |
| `measured`         | Yes, `claimed` or `on_list` (already on a phone) | Proposed: a new line with this send's amount only. Open: see question list (Q2).                |
| Any                | No                                               | A new line.                                                                                     |
| `measured` (owner) | A hand-added "Coriander" is open in Reminders    | Beryl does not know. It sends its own line ("Coriander · 2 bunches"). This is owner decision 5. |

### 4. Review

The review step is a checklist (#22):

- Groups in recipe order, or by catalog food group. "Not sure" comes first.
- `pantry` groups are unticked. All other groups are ticked.
- The amount of a `measured` group is a text field. The person can change it. Beryl sends the text as it is.
- The kind of a group can be changed for this send.
- Under "Not sure", each group has a kind picker. The pick is saved to the catalog.
- One button: "Send to list". After the send, Beryl offers a link that runs the Shortcut on the phone.

Labels in the review step stay plain. Any intro line follows [Voice](voice.md).

### 5. Send

"Send to list" calls `grocery_queue_send` ({N-SEND}). The function writes all lines in one transaction: new lines, merges into pending lines, and the recipe links. It returns how many lines it queued, merged, and skipped.

### Typed items

Today the Groceries page has a form to queue a typed title. Whether `v2` keeps it is open: see question list (Q7). If it stays, a typed item becomes a Beryl line with the marker, no recipes, and the Groceries page as its URL. Its kind comes from the catalog when the title matches.

## The marker

Each reminder that Beryl adds carries the marker in two fields:

| Reminder field | Value                                                                                           | Example                                   |
| -------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------- |
| Title          | The ingredient name, then `·` and the amount when there is one.                                 | `Onions · 3`, `Milk`                      |
| Notes          | Start with `via Beryl`. Then `·` and the recipe names, cut to fit 500 characters.               | `via Beryl · Chilli, Dal`                 |
| URL            | The recipe page for one recipe, the plan page for several, the Groceries page for a typed item. | `<app url>/recipes/<recipe id>?line=<id>` |

- Tapping the URL in Reminders opens the recipe in Beryl.
- The `line` parameter carries the line id. It lets Beryl find its line on a push even when a person edits the title or the notes. The web app ignores the parameter. Whether the line id goes in the URL, or Beryl uses a reminder identifier or a reference in the notes, is open: see question list (Q8). The spike (#124) checks whether Shortcuts can set and read the URL.
- `<app url>` comes from the Edge Function setting `BERYL_APP_URL` in the Supabase secret store. It is never in the repo. The database stores paths only.
- The ingredient name is the catalog name with a capital first letter, or the parsed item text when the line has no catalog ingredient.

## The phone-side filter and the server fallback

The Shortcut finds the reminders to send with "Find Reminders":

- **Filter on the phone (preferred).** List is the device's list, and Notes begins with (or contains) `via Beryl`. Only Beryl's reminders leave the phone. The push says `"scope": "marked"`.
- **Server fallback.** If the spike shows that the notes filter is not simple or not reliable, the Shortcut sends every reminder of the list, and the push says `"scope": "all"`. The Edge Function keeps an item only when its URL has a `line` parameter or its notes start with `via Beryl`. It drops every other item before the RPC. It stores nothing about a dropped item and logs nothing about it. The response gives only the count, `ignored`.
- A tag (for example `#Beryl`) is another possible phone-side marker. Open: see question list (Q9).

The Shortcut includes completed reminders from the last few days. The spike (#124) decides how many days.

## The list name per device

- The person picks the Reminders list once, when they install the Shortcut. The Shortcut keeps it as an install question.
- Each push sends the list name (`list`). Beryl stores it on the device for display: the Devices page and the Groceries page show "Sends to: Groceries".
- Beryl shows a warning when a device reports a list name that differs from the expected one. What "expected" means is open: see question list (Q4). The warning is visible but quiet, as in [Needs attention](needs-attention.md).
- Each line remembers the list name where a phone last saw it. A push from one list never marks lines on another list as removed. See [Line states](#line-states).

## Contract v2

### Endpoints

The endpoints are one Supabase Edge Function, `grocery-sync`. The base URL is:

```
<your-supabase-url>/functions/v1/grocery-sync
```

Replace `<your-supabase-url>` with the project URL. Never put the real URL in the repo.

| Call | Method | Path       | Contract     |
| ---- | ------ | ---------- | ------------ |
| Pull | `POST` | `/v2/pull` | `v2`         |
| Push | `POST` | `/v2/push` | `v2`         |
| Pull | `POST` | `/v1/pull` | `v1`, legacy |
| Push | `POST` | `/v1/push` | `v1`, legacy |

The headers are the same as in `v1`: `Authorization: Bearer <device token>`, and optionally `Content-Type: application/json`. The function does not need a Supabase key. Do not send one.

### Pull request

Send an empty body or `{}`. The function ignores other fields.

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

- `items` holds lines in the state `pending`, oldest first, at most 100. It also holds lines claimed by this device, and lines whose claim is older than 10 minutes.
- The pull **claims** each line it returns: state `claimed`, this device, now. Another phone that pulls within 10 minutes does not get the line. This is #126.
- `ids`, `titles`, `notes`, and `urls` hold the same values as flat lists, in the same order. They are easier to use in Shortcuts.
- `more` is `true` when more lines wait. The next run gets them.
- The Shortcut adds each item as a new reminder in the device's list, with the title, the notes, and the URL.

### Push request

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

| Field        | Type                  | Required | Notes                                                                                                                                                |
| ------------ | --------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list`       | text                  | Yes      | The name of the Reminders list. Up to 100 characters, cleaned like every text field.                                                                 |
| `scope`      | `"marked"` or `"all"` | Yes      | `marked`: the phone sent only marked reminders. `all`: the phone sent every reminder; the server drops unmarked ones.                                |
| `items`      | list                  | Yes      | The marked reminders that are open, and those completed in the lookback window. A missing `items` is refused (400).                                  |
| `allowEmpty` | `true`                | No       | An empty `items` is refused unless this is `true`. The Shortcut sets it only after it counted zero marked reminders. This is #127, kept for `v2`.    |
| `delivered`  | list                  | No       | The lines from the pull that the Shortcut added. Each entry is a line id as text, or `{ "line", "reminderId" }`. Unknown ids are ignored. Up to 100. |

Each item in `items`:

| Field         | Type                     | Required | Notes                                                                                   |
| ------------- | ------------------------ | -------- | --------------------------------------------------------------------------------------- |
| `title`       | text                     | Yes      | The reminder title. Stored on the line as last seen. Up to 200 characters.              |
| `notes`       | text                     | No       | Used for the marker check with `scope: "all"`. Not stored.                              |
| `url`         | text                     | No       | The line id is read from its `line` parameter. Up to 500 characters. Not stored.        |
| `completed`   | `true`/`false`           | No       | The same readings as in `v1`: also `"Yes"`/`"No"`, `"true"`/`"false"`, `1`/`0`.         |
| `completedAt` | text, ISO 8601 with zone | No       | As in `v1`. Other formats are ignored.                                                  |
| `id`          | text                     | No       | A reminder identifier, if the spike shows that Shortcuts gives a stable one. Up to 200. |

- An item whose line id is unknown, or whose line is in another state that the push cannot change, counts as `unknown`. A reminder that a person copied by hand, with the URL, is such a case.
- Two items with the same line id are merged: open when any copy is open, with the latest completion date.

### Line states

| State     | Meaning                                                 | Set by                                                                                      |
| --------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `pending` | Queued. No phone has it yet.                            | `grocery_queue_send`.                                                                       |
| `claimed` | A phone pulled it. It may be in Reminders.              | Pull. A claim older than 10 minutes can be taken by another phone.                          |
| `on_list` | A phone saw it open in Reminders, or acknowledged it.   | Push: the item is open, or its id is in `delivered`.                                        |
| `bought`  | A phone saw it completed. A purchase row exists.        | Push: the item is completed. One purchase per line, ever (#125).                            |
| `removed` | It was on the list and is gone without being completed. | Push: an `on_list` line whose `list_name` is this push's list, and which is not in `items`. |

Rules:

- A `removed` line that shows up again goes back to `on_list`. A `bought` line that shows up open goes back to `on_list`. Its purchase row stays.
- An absent `bought` line stays `bought`. Completed reminders leave the lookback window, and that is normal.
- A push from list "B" never changes a line last seen on list "A".
- A repeated push changes no line and no purchase. Only the device's last-used time changes. The `packages/db` tests check this for each row of the table.
- The purchase time is `completedAt` when the item has one (`completed_at_source = 'reminders'`), else the push time (`'observed'`).

### Push response

```json
{
  "version": 2,
  "ok": true,
  "summary": "Beryl: 1 bought, 1 added. 4 of ours on the list.",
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

| Field         | Meaning                                                                     |
| ------------- | --------------------------------------------------------------------------- |
| `list`        | The list name as stored for the device.                                     |
| `listChanged` | `true` when the reported list name differs from the expected one (Q4).      |
| `seen`        | Items matched to a Beryl line.                                              |
| `delivered`   | Lines that moved from `pending` or `claimed` to `on_list`.                  |
| `bought`      | Purchases recorded from this push.                                          |
| `removed`     | Lines that moved to `removed`.                                              |
| `unknown`     | Marked items with no known line.                                            |
| `ignored`     | Unmarked items dropped by the server (`scope: "all"` only). Always a count. |
| `skipped`     | Items with no usable title.                                                 |
| `open`        | Beryl lines in `on_list` for this list after the push.                      |

### Errors and limits

Errors have the same shape and codes as `v1` (see [Errors](#errors)), with `"version": 2`. Two more cases give 400 `bad_request`: a missing `items`, and an empty `items` without `allowEmpty: true`. A missing or unknown `list` or `scope` also gives 400.

The limits are those of `v1` (see [Limits](#limits)), plus: `list` 100 characters, `url` 500 characters, `delivered` 100 entries.

### Text cleaning

As in `v1`: every text field is cleaned with `cleanTextLine` before use, and the web app shows text as plain text.

## What Beryl stores (v2)

Beryl stores its own lines, their states, and one purchase per bought line. It stores nothing about hand-added items: no title, no count per item, no notes, no URL.

This section is the data plan. No migration is written yet. Each change below names its build issue. Every migration follows `CLAUDE.md` rules 4 to 6 and [the migration workflow](../supabase/README.md).

### New enums

| Enum                  | Values                                               | Issue      |
| --------------------- | ---------------------------------------------------- | ---------- |
| `grocery_buy_as`      | `pantry`, `whole`, `measured`                        | {N-BUYAS}  |
| `grocery_line_status` | `pending`, `claimed`, `on_list`, `bought`, `removed` | {N-SCHEMA} |

### Changed and new tables

| Table                   | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Issue      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- |
| `canonical_ingredients` | Add `buy_as grocery_buy_as` (nullable). Null means "not sure". A second migration sets starter values on catalog rows where it is null.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | {N-BUYAS}  |
| `grocery_queue`         | Add `status grocery_line_status not null default 'pending'`, `status_at timestamptz not null default now()`, `canonical_ingredient_id uuid` (references `canonical_ingredients`, `on delete set null`), `item_norm text`, `buy_as grocery_buy_as`, `amount_text text` (up to 200), `amounts jsonb not null default '[]'` (a list of `{quantity, unit}`), `url_path text`, `claimed_device_id uuid` (references `grocery_devices`, `on delete set null`), `claimed_at timestamptz`, `list_name text`, `last_seen_at timestamptz`, `last_seen_title text`, `reminder_id text`. `title` stays: it is the ingredient name, without the amount. | {N-SCHEMA} |
| `grocery_queue_recipes` | New. `queue_id uuid` (references `grocery_queue`, `on delete cascade`), `recipe_id uuid` (references `recipes`, `on delete cascade`), primary key on both. It links a line to the recipes it serves. No serial key.                                                                                                                                                                                                                                                                                                                                                                                                                        | {N-SCHEMA} |
| `grocery_devices`       | Add `list_name text` (the expected name; up to 100), `reported_list_name text`, `reported_list_name_at timestamptz`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | {N-SCHEMA} |
| `grocery_purchases`     | Add `queue_id uuid` (references `grocery_queue`, `on delete set null`) with a unique index where it is not null, and `canonical_ingredient_id uuid` (`on delete set null`). A `v2` purchase has `item_key = 'q:' \|\| queue_id`.                                                                                                                                                                                                                                                                                                                                                                                                           | {N-SCHEMA} |
| `grocery_list_items`    | No change. Only `v1` writes it. It is dropped with `v1` ({N-V1}).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | {N-V1}     |
| `recipe_ingredients`    | No change now. A per-recipe-line kind override is open: see question list (Q1).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | none       |

`v1` keeps working on `grocery_queue` while both contracts exist. A `v2` line also sets `delivered_at` and `delivered_device_id` when it reaches `on_list`, so the `v1` constraint and the `v1` pull stay true.

### Grants and RLS

Production has no grocery data, so no data migration is needed. Each new column gets its grants in the same migration.

| Object                          | `authenticated`                                                                                                                | `service_role` | `anon` |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------- | ------ |
| `canonical_ingredients.buy_as`  | Covered by the table grant (select, update). Policies: admin and editor.                                                       | None           | None   |
| `grocery_queue` new columns     | Select only. No insert or update grant on them: only `grocery_queue_send` and the sync functions write them.                   | None           | None   |
| `grocery_queue` delete policy   | Replace `delivered_at is null` with `status = 'pending'`.                                                                      | None           | None   |
| `grocery_queue_recipes`         | Select. Policy: admin and editor only (the groceries role cannot read recipes).                                                | None           | None   |
| `grocery_devices` new columns   | Add the three columns to the column-level select grant (the grant lists columns). Update on `list_name` only. Policies: admin. | None           | None   |
| `grocery_purchases` new columns | Covered by the table select grant.                                                                                             | None           | None   |

#217 then narrows the select on `grocery_queue` to the columns the Groceries page reads.

### New functions

Each function revokes execute from `public` and `anon`, and grants execute only to the roles below, in the same migration (`CLAUDE.md` rule 5). Each is `security definer` with `set search_path = ''`.

| Function                                                                                               | Execute         | What it does                                                                                                                                                                                                                                                 | Issue    |
| ------------------------------------------------------------------------------------------------------ | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| `grocery_queue_send(p_lines jsonb) returns jsonb`                                                      | `authenticated` | Checks `current_member_role()`: admin or editor for lines with recipes; also groceries for a typed line (if Q7 keeps them). Writes new lines, merges into pending lines, skips `whole` and `pantry` lines with an open line, links recipes. One transaction. | {N-SEND} |
| `grocery_sync_pull_v2(p_token_hash text, p_max_items integer) returns jsonb`                           | `service_role`  | Claims and returns lines, with title, notes, and URL path composed from the line and its recipes.                                                                                                                                                            | #126     |
| `grocery_sync_push_v2(p_token_hash text, p_list text, p_items jsonb, p_delivered jsonb) returns jsonb` | `service_role`  | Applies the line state rules, records purchases, stores the reported list name. Runs under the same advisory lock as `v1`.                                                                                                                                   | #125     |

The Edge Function does the `allowEmpty`, `scope`, and marker checks before it calls the push function. The push function never receives an unmarked item.

`service_role` keeps no privilege on any table (#152). It can run the sync functions only.

### Who can read and write (v2)

| Table                   | Read                            | Write through the API                                       |
| ----------------------- | ------------------------------- | ----------------------------------------------------------- |
| `grocery_devices`       | Admins (not the hash)           | Admins: issue, rename, revoke, set `list_name`.             |
| `grocery_queue`         | Admins, editors, groceries role | Through `grocery_queue_send` only. Delete a `pending` line. |
| `grocery_queue_recipes` | Admins, editors                 | None. `grocery_queue_send` writes it.                       |
| `grocery_purchases`     | Admins, editors, groceries role | None. The push function writes it.                          |

## Open questions

These choices wait for the owner. The docs and the build issues follow the "proposed" option until the owner decides. The full question list, with trade-offs, is in the pull request for #291.

| Id  | Question                                                                                  | Proposed                                                                              |
| --- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Q1  | Where can a person set a buy-as kind for one recipe line?                                 | Catalog only for now; change for this send in the review step.                        |
| Q2  | A `measured` ingredient already has an open Beryl line. Merge or add a line?              | Merge into a pending line; add a new line once a phone has it.                        |
| Q3  | Which unit conversions are safe before #292?                                              | Same unit; g and kg; ml and l; oz and lb. Spoons and cups listed.                     |
| Q4  | A device reports another list name. Compared with what?                                   | The name the device first reported, with "Use the new name".                          |
| Q5  | What does a ticked `pantry` item send?                                                    | One line with no amount, as `whole`.                                                  |
| Q6  | An ingredient with no catalog row gets a kind under "Not sure". Where does the choice go? | This send only. The line stays in To fix.                                             |
| Q7  | Does `v2` keep typed items on the Groceries page?                                         | Yes, as Beryl lines with the marker.                                                  |
| Q8  | How does Beryl find its line in a push?                                                   | The line id in the URL (`?line=`).                                                    |
| Q9  | What marker does the phone filter on?                                                     | Notes start with `via Beryl` (owner decision 1); a tag if the spike shows notes fail. |
| Q10 | When is `v1` removed?                                                                     | After the `v2` Shortcut has run on a phone.                                           |

## Build order

Work top to bottom. Items on one line can run in parallel. The roadmap (#36) holds the same order.

1. #124 (owner phone spike, with the `v2` checks). The agent steps below that do not need the phone go first.
2. {N-BUYAS} (buy-as kind and starter values); {N-SCHEMA} (`v2` tables); {N-COMBINE} (combine logic in `packages/core`).
3. {N-SEND} (send function); #126 (`v2` pull with claims); #125 (`v2` push, one purchase per line); #217 (groceries role polish).
4. #22 (review step and send from a recipe); #127 (`v2` routes in the Edge Function, refuse an empty push).
5. {N-PAGE} (Groceries page shows Beryl lines); {N-LIST} (list name per device and the warning); {N-PLAN} (add the week from the plan).
6. #19 (the `v2` Shortcut and its guide; the owner builds it).
7. #145 (sync health); #153 (rate limit per device token).
8. {N-V1} (remove `v1`).

After the MVP: #146 (purchase history, Beryl lines only); #21 (stock hints from Beryl purchases). #20 is closed: a Beryl line already carries its catalog ingredient.

## Device tokens

### Format

A token is `bgs_` and then 43 base64url characters: 32 random bytes, 256 bits. The prefix helps secret scanners find a leaked token.

### Why a plain SHA-256 hash is enough

Beryl stores only the SHA-256 hash of the token. A slow password hash is not necessary, because the token is random and long. Nobody can guess it from a list of likely values. The database finds the device by its hash, so no code compares secrets, and a constant-time comparison is not necessary.

### Life cycle

1. **Issue.** An admin opens More, then Devices, enters a name, picks a role, and presses "Issue token". Groceries is selected first; it is all grocery sync needs. Editor also lets the device add recipes from the share sheet (see [Share to Beryl](share-to-beryl.md)). The role is never Admin, and never above the role of the member who adds the device. The web server makes the token with `crypto.randomBytes`, stores the hash, and shows the token once, with a copy button. Beryl does not store or log the token. If the admin loses it, they issue a new device.
2. **Use.** The Shortcut sends the token in the `Authorization` header. The Edge Function checks its shape, hashes it, and passes the hash to the database. The database finds the active device with that hash, or refuses the call. Each accepted call records `last_used_at`, and `last_pull_at` or `last_push_at`.
3. **Revoke.** An admin presses Revoke. The token stops working at once. A revoked device stays in the list for reference. It cannot be restored. Issue a new device instead.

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

The request handling, the text cleaning, the snapshot preparation, the summary, and the token hash are in `packages/core/src/groceries/`. The combine logic ({N-COMBINE}) goes there too, but the Edge Function does not need it. They have Vitest tests there. The Edge Function cannot import `@beryl/core` as a package, because the deploy bundles only `supabase/functions/`. So `supabase/functions/grocery-sync/core/` holds generated copies of the files it needs. Each copy has a header that names its source.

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

For `v1`, the function needs no secrets of its own. It uses `SUPABASE_URL` and the secret key that Supabase supplies. For `v2`, set `BERYL_APP_URL` (the web app's address, with no trailing slash) in the Supabase secret store before the first `v2` pull.

### Check after deploy

Use a test device, and delete its token from your shell history after. These steps check `v1`. #127 adds the `v2` steps.

1. In Beryl, open More, then Devices. Issue a token named "Test".
2. Pull:

   ```bash
   curl -sS -X POST "<your-supabase-url>/functions/v1/grocery-sync/v1/pull" \
     -H "Authorization: Bearer <token>"
   ```

   Expect `"ok": true` and `"summary": "Beryl: nothing to add."` (or the queued items).

3. Push one item:

   ```bash
   curl -sS -X POST "<your-supabase-url>/functions/v1/grocery-sync/v1/push" \
     -H "Authorization: Bearer <token>" -H "Content-Type: application/json" \
     -d '{"items": [{"title": "Test item"}]}'
   ```

   Expect `"added": 1`. Open the Groceries tab and look for "Test item". Send the same request again and expect `"added": 0`.

4. Push `{"items": []}` to clear the test item.
5. Revoke the test device. Send the pull again and expect status 401.
6. Look at the function logs. Confirm they hold no token and no item text.

## Legacy: contract v1

This is the deployed contract of #18. No phone uses it. It sends Beryl the **whole** Reminders list, hand-added items included, which the owner no longer wants (#291). Do not build on it. {N-V1} removes it after the `v2` Shortcut has run on a phone (Q10).

### v1 design

- The Reminders list is the source of truth. Beryl never writes to Reminders.
- Each run makes two calls:
  1. **Pull.** The Shortcut gets the items that Beryl queued. It adds them to Reminders.
  2. **Push.** The Shortcut sends a snapshot of the whole list: the open items and the recently completed items. It also acknowledges the queued items that it added.
- Beryl compares each snapshot with the previous one. It records a purchase when an item is completed since the last snapshot. It keeps a mirror of the list for the Groceries page.

### Headers

| Header          | Value                   | Required |
| --------------- | ----------------------- | -------- |
| `Authorization` | `Bearer <device token>` | Yes      |
| `Content-Type`  | `application/json`      | No       |

### v1 pull

Send an empty body or `{}`. The response:

```json
{
  "version": 1,
  "ok": true,
  "summary": "Beryl: 2 items to add.",
  "count": 2,
  "more": false,
  "items": [
    { "id": "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b", "title": "Rice" },
    { "id": "7a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d", "title": "Lentils" }
  ],
  "ids": ["6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b", "7a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d"],
  "titles": ["Rice", "Lentils"]
}
```

- `items` holds the pending queue items, oldest first. There are at most 100.
- `ids` and `titles` hold the same values as `items`, as flat lists. Use `titles` to add the reminders, and send `ids` back in the push as `delivered`.
- `more` is `true` when more than 100 items wait.
- A pull changes no queue item. If the run stops before the push, the next pull returns the same items again.

### v1 push

```json
{
  "items": [
    { "title": "Milk" },
    { "title": "Eggs", "completed": true, "completedAt": "2026-11-14T09:30:00-08:00" },
    { "title": "Bread", "id": "<reminder identifier>", "notes": "wholemeal" }
  ],
  "delivered": ["6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b"]
}
```

`items` is the whole list: every open item and every recently completed item. Each item is an object with these fields, or a plain string (an open item with that title):

| Field         | Type                     | Required | Notes                                                                         |
| ------------- | ------------------------ | -------- | ----------------------------------------------------------------------------- |
| `title`       | text                     | Yes      | The reminder title. An item with no usable title is skipped and counted.      |
| `completed`   | `true`/`false`           | No       | Also accepts `"Yes"`/`"No"`, `"true"`/`"false"`, `1`/`0`. See below.          |
| `completedAt` | text, ISO 8601 with zone | No       | For example `2026-11-14T09:30:00-08:00` or `...Z`. Other formats are ignored. |
| `id`          | text                     | No       | A stable Reminders identifier, if Shortcuts gives one. Up to 200 characters.  |
| `notes`       | text                     | No       | Stored and shown on the Groceries page.                                       |

- When `completed` is missing or not readable, the item is completed only if it has a `completedAt`.
- In Shortcuts, format the completion date as "ISO 8601". A date such as "Nov 14, 2026 at 9:30 AM" has no time zone, so Beryl ignores it.
- `delivered` is optional. It is the list of queue `ids` from the pull that the Shortcut added. Unknown ids and ids that are already delivered are ignored, so a retry is safe. A single id as text is also accepted.
- A missing `items` field means an empty list. An empty list removes every item from the mirror.

The response:

```json
{
  "version": 1,
  "ok": true,
  "summary": "Beryl: 2 new, 1 bought, 1 added from Beryl. 14 on the list.",
  "added": 2,
  "reopened": 0,
  "renamed": 0,
  "removed": 0,
  "bought": 1,
  "delivered": 1,
  "open": 14,
  "completed": 3,
  "skipped": 0
}
```

| Field       | Meaning                                                                |
| ----------- | ---------------------------------------------------------------------- |
| `added`     | New open items.                                                        |
| `reopened`  | Items that were completed and are open again.                          |
| `renamed`   | Items with an `id` whose title changed (not only its case or spacing). |
| `removed`   | Items that were in the last snapshot and are not in this one.          |
| `bought`    | Purchases recorded from this snapshot.                                 |
| `delivered` | Queue items marked delivered.                                          |
| `open`      | Open items in this snapshot, after merging duplicates.                 |
| `completed` | Completed items in this snapshot, after merging duplicates.            |
| `skipped`   | Items left out because they had no usable title.                       |

When nothing changed, the summary is, for example, `Beryl: No changes. 14 on the list.`

### Errors

Every error is JSON with the same shape:

```json
{
  "version": 1,
  "ok": false,
  "error": "unauthorized",
  "summary": "Beryl: this device is not allowed to sync. Check its token."
}
```

Some errors also have a `detail` field with one sentence.

| Status | `error`              | When                                                                              |
| ------ | -------------------- | --------------------------------------------------------------------------------- |
| 400    | `bad_request`        | The body is not a JSON object, `items` is not a list, or there are too many acks. |
| 401    | `unauthorized`       | The token is missing, malformed, unknown, or revoked. All four look the same.     |
| 404    | `not_found`          | The path does not end in a known call, such as `/v1/pull` or `/v1/push`.          |
| 405    | `method_not_allowed` | The method is not `POST`.                                                         |
| 413    | `too_large`          | The body is over 256 KiB, or `items` has more than 500 entries.                   |
| 500    | `server_error`       | Something else failed. Try again later.                                           |

The Shortcut should show `summary` for an error too.

### Limits

| Limit              | Value     | What happens when it is passed |
| ------------------ | --------- | ------------------------------ |
| Request body       | 256 KiB   | 413                            |
| Items in one push  | 500       | 413                            |
| Ids in `delivered` | 100       | 400                            |
| Items in one pull  | 100       | `more` is `true`               |
| Title              | 200 chars | The title is cut               |
| Notes              | 500 chars | The notes are cut              |
| `id`               | 200 chars | The `id` is ignored            |

### Text cleaning (v1)

Item text is untrusted. Before Beryl stores any text, it removes control characters, zero-width characters, and bidirectional controls. It collapses whitespace and normalises the text to Unicode NFC. It uses `cleanTextLine` from `@beryl/core`. The web app shows the text as plain text, never as HTML.

### v1 item identity

Each item has a key:

- `id:<id>` when the item has an `id`.
- `t:<normalised title>` when it has none. The normalised title is the cleaned title in lowercase. So `Milk`, `milk`, and ` MILK` are the same item.

Items with the same key in one snapshot are merged. The merged item is open when any copy is open. Its completion date is the latest date of its copies. Its title is the title of the first open copy, or of the first copy when none is open.

Two items with the same title and different `id` values stay separate.

### v1 diff

For each push, Beryl compares the snapshot with the mirror (the previous snapshot):

| Snapshot                             | Mirror    | Result                              |
| ------------------------------------ | --------- | ----------------------------------- |
| Open item, new key                   | Not there | `added`                             |
| Open item                            | Completed | `reopened`                          |
| Same key, different normalised title | There     | `renamed` (only possible with `id`) |
| Not there                            | There     | `removed`                           |
| Same as the mirror                   | Same      | Nothing. The row is not written.    |

Without an `id`, a rename looks like a removal and an addition.

### v1 purchases

Beryl records a purchase in two cases:

1. **The item has a completion date.** Beryl records `(key, completion date)` once. The pair is unique, so the same date is never recorded twice.
2. **The item has no completion date.** Beryl records a purchase when the mirror had the item open and the snapshot has it completed. The purchase time is the sync time.

A known fault: when a device sends ids one day and none the next, the same purchase is recorded twice. `v2` removes the fault, because a purchase belongs to one line (#125).

A snapshot that is the same as the last one changes no row in the mirror, the purchases, or the queue.

### v1 storage

| Table                | What it holds                                                              | Who can read it                 |
| -------------------- | -------------------------------------------------------------------------- | ------------------------------- |
| `grocery_devices`    | Device name, role, SHA-256 hash of the token, created, last used, revoked. | Admins (not the hash)           |
| `grocery_list_items` | The mirror: key, title, normalised title, notes, completed, date.          | Admins, editors, groceries role |
| `grocery_queue`      | Items to add, who queued them, when, and which device delivered them.      | Admins, editors, groceries role |
| `grocery_purchases`  | Key, title, completion time, where the time came from, device.             | Admins, editors, groceries role |

Writes:

- Admins issue devices (name, role, and hash only), rename them, and revoke them. Nobody can change a hash or a role, or restore a revoked device. Nobody can delete a device through the API.
- Admins, editors, and the groceries role add items to the queue (title only), and remove items that are still pending.
- Only the sync functions write the mirror and the purchases, and mark queue items delivered.
- `anon` has no privilege on any of these tables. `service_role` has none either.

The groceries role can use the Groceries tab, so it gets the same grocery access as editors. It cannot manage devices.
