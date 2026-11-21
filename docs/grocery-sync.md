# Grocery sync

This page describes how Beryl syncs with the iCloud Reminders grocery list. It gives the contract that the iOS Shortcut uses, the device token life cycle, what Beryl stores, how Beryl finds purchases, and how to deploy the Edge Function.

Issue: #18. The Shortcut template and the setup guide are issue #19.

## The design

- The Reminders list is the source of truth. Beryl never writes to Reminders.
- An iOS Shortcut on a family phone is the only bridge. It runs on a schedule or on a trigger.
- Each run makes two calls:
  1. **Pull.** The Shortcut gets the items that Beryl queued, for example recipe ingredients. It adds them to Reminders.
  2. **Push.** The Shortcut sends a snapshot of the whole list: the open items and the recently completed items. It also acknowledges the queued items that it added.
- Beryl compares each snapshot with the previous one. It records a purchase when an item is completed since the last snapshot. It keeps a mirror of the list for the Groceries page.
- Each response has a short `summary`. The Shortcut shows it in a notification.

## Endpoints

The endpoints are one Supabase Edge Function, `grocery-sync`. The base URL is:

```
<your-supabase-url>/functions/v1/grocery-sync
```

Replace `<your-supabase-url>` with the project URL. Never put the real URL in the repo.

| Call | Method | Path       |
| ---- | ------ | ---------- |
| Pull | `POST` | `/v1/pull` |
| Push | `POST` | `/v1/push` |

`v1` is the contract version. A change that breaks the Shortcut gets a new version, and `v1` stays until no Shortcut uses it.

### Headers

| Header          | Value                   | Required |
| --------------- | ----------------------- | -------- |
| `Authorization` | `Bearer <device token>` | Yes      |
| `Content-Type`  | `application/json`      | No       |

The function does not need a Supabase key. Do not send one.

### Pull request

Send an empty body or `{}`. The function ignores other fields.

### Pull response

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
- `ids` and `titles` hold the same values as `items`, as flat lists. They are easier to use in Shortcuts. Use `titles` to add the reminders, and send `ids` back in the push as `delivered`.
- `more` is `true` when more than 100 items wait. The next run gets them.
- A pull changes no queue item. If the run stops before the push, the next pull returns the same items again. So the Shortcut should skip a title that is already open in Reminders.

### Push request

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
- `delivered` is optional. It is the list of queue `ids` from the pull that the Shortcut added to Reminders. Unknown ids and ids that are already delivered are ignored, so a retry is safe. A single id as text is also accepted.
- A missing `items` field means an empty list. An empty list removes every item from the mirror.

### Push response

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
| 404    | `not_found`          | The path does not end in `/v1/pull` or `/v1/push`.                                |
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

### Text cleaning

Item text is untrusted. Before Beryl stores any text, it removes control characters, zero-width characters, and bidirectional controls. It collapses whitespace and normalises the text to Unicode NFC. It uses `cleanTextLine` from `@beryl/core`. The web app shows the text as plain text, never as HTML.

## How Beryl matches items and finds purchases

### Item identity

Each item has a key:

- `id:<id>` when the item has an `id`.
- `t:<normalised title>` when it has none. The normalised title is the cleaned title in lowercase. So `Milk`, `milk`, and ` MILK` are the same item.

Items with the same key in one snapshot are merged. The merged item is open when any copy is open. Its completion date is the latest date of its copies. Its title is the title of the first open copy, or of the first copy when none is open.

Two items with the same title and different `id` values stay separate.

### The diff

For each push, Beryl compares the snapshot with the mirror (the previous snapshot):

| Snapshot                             | Mirror    | Result                              |
| ------------------------------------ | --------- | ----------------------------------- |
| Open item, new key                   | Not there | `added`                             |
| Open item                            | Completed | `reopened`                          |
| Same key, different normalised title | There     | `renamed` (only possible with `id`) |
| Not there                            | There     | `removed`                           |
| Same as the mirror                   | Same      | Nothing. The row is not written.    |

Without an `id`, a rename looks like a removal and an addition.

### Purchases

Beryl records a purchase in two cases:

1. **The item has a completion date.** Beryl records `(key, completion date)` once. The pair is unique, so the same date is never recorded twice. This also covers an item that was added and completed between two runs, and a completed copy next to a new open copy ("re-added after buying").
2. **The item has no completion date.** Beryl records a purchase when the mirror had the item open and the snapshot has it completed. The purchase time is the sync time.

Without a completion date, Beryl cannot see an item that was added and completed between two runs. Send `completedAt` when Shortcuts can give it.

The first push records every recently completed item that has a date as a purchase, on its real date.

### Repeated snapshots

A snapshot that is the same as the last one changes no row in the mirror, the purchases, or the queue. Only the device's last-used time changes. The `packages/db` tests check this for every case in the table above.

## What Beryl stores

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
Shortcut ──HTTPS──▶ Edge Function grocery-sync ──PostgREST rpc──▶ grocery_sync_pull / grocery_sync_push
                    (checks shape, cleans, hashes)                   (security definer, one transaction)
Web app (publishable key, RLS) ──▶ grocery_queue, grocery_list_items, grocery_devices, grocery_last_sync()
```

- The Edge Function uses the project's secret key for one thing: to call the two sync functions through PostgREST. It reads `SUPABASE_SECRET_KEYS` (the `default` key), or `SUPABASE_SERVICE_ROLE_KEY` when the new keys are not set up. Supabase supplies both. You set no secret yourself.
- `service_role` can run `grocery_sync_pull` and `grocery_sync_push`, and has no privilege on the grocery tables. The functions are `security definer`. They check the token hash and do all the work in one transaction. So a leaked hash alone is not enough to sync: the caller also needs the secret key.
- The web app uses no secret key. It reads and writes as the signed-in user, so RLS applies.
- Pushes run one at a time (an advisory lock), so two phones cannot interleave their diffs.

### Shared code

The request handling, the text cleaning, the snapshot preparation, the summary, and the token hash are in `packages/core/src/groceries/`. They have Vitest tests there. The Edge Function cannot import `@beryl/core` as a package, because the deploy bundles only `supabase/functions/`. So `supabase/functions/grocery-sync/core/` holds generated copies of those files. Each copy has a header that names its source.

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

The function needs no secrets of its own. It uses `SUPABASE_URL` and the secret key that Supabase supplies.

### Check after deploy

Use a test device, and delete its token from your shell history after.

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

## Not covered here

- Mapping items to canonical ingredients and the purchase history view (issue #20).
- Skipping queued items that are already on the list (issue #22). Today the Shortcut should skip them.
- The Shortcut itself (issue #19). The contract above is all it needs.
