# Add recipes: async shares (design)

Status: design, 30 Nov 2026. Not built yet. Build issues: #525, #526. The current contract is in [Add recipes](add-recipes.md).

This page describes how a share from the iPhone share sheet becomes quick for the person, never lost, and visible on the Import page. The Shortcut does not change.

## Goals

1. **Fast.** The share sheet never waits more than about 8 seconds.
2. **Never lost.** Every share is recorded before Beryl reads the page, whatever happens next.
3. **Visible.** Every share shows on the Import page with its result: saved, updated, kept, To fix, or failed.
4. **Feedback in the Shortcut.** When the result is ready in time, the notification gives it. When it is not, the notification says that Beryl is still reading, and where to look.

## What the person sees

1. In any app, the person presses Share, then **Add recipes**.
2. A notification shows within about 8 seconds:
   - The result is ready: the same lines as today, for example `Beryl: saved "Lentil soup" to try.` or `Beryl: no recipe found. The link is in To fix.`
   - The result is not ready: `Beryl: got it. Still reading the page; the result will be on the Import page.`
3. On the Import page, a list "From your phone" shows the newest shares, newest first: the time, the site (host name only), and the result. A saved, updated or kept share links to the recipe. A To fix share links to its To fix item. A failed share has **Try again**.

## Server flow

The request is the same as today (`POST /v1/recipes`, see [Add recipes](add-recipes.md#request)). The checks before any work stay as they are: method, size, token, device purpose, rate limit (`recipes_begin`).

1. **Record.** After the checks, the function writes one share row with state `working`: device, link, the copied text (cut to the To fix limit), `text_source`, and the time. If an open `working` share for the same link and household already exists from the last 2 minutes, the function answers with that share and starts no second read.
2. **Read with a time limit.** The function starts the same work as today (fetch, read, save or To fix) and waits for it for at most 8 seconds.
3. **Done in time.** The function writes the result to the share row and answers as today, with two more fields: `share_id` and `state` (the final state).
4. **Not done in time.** The function answers `202` with `ok: true`, `result: "working"`, `state: "working"`, `share_id`, and the "still reading" summary. The work goes on in the background (`EdgeRuntime.waitUntil`). When it ends, it writes the result to the share row.
5. **Lost work.** A share that stays `working` for more than 10 minutes (for example, the function was stopped) counts as `failed` when it is read, with reason `timeout`. **Try again** on the Import page runs the read again from the web app with the same link and text.

The background step must finish inside the Edge Function run limits ([Supabase limits](https://supabase.com/docs/guides/functions/limits), checked 30 Nov 2026):

- Wall clock: 150 seconds on the Free plan, 400 seconds on paid plans, per worker, including background tasks.
- CPU time: 2 seconds per worker. Waiting on the network does not count. This is the tight limit: reading a large page and parsing its ingredient lines uses CPU. Keep the page fetch limit (8 seconds, 2 MB) as it is.
- Memory: 256 MB.

`EdgeRuntime.waitUntil(promise)` keeps the worker running until the promise settles; a limit stops it partway ([Supabase background tasks](https://supabase.com/docs/guides/functions/background-tasks)). So the background work must write `failed` in a `catch`, and the 10-minute `working` rule covers a worker that was stopped. Local runs need `policy = "per_worker"` under `[edge_runtime]` in `supabase/config.toml`, or the CLI stops background tasks after each request.

### Share states

| State      | Meaning                                                   | Links to        |
| ---------- | --------------------------------------------------------- | --------------- |
| `working`  | Beryl is reading the page.                                | nothing         |
| `saved`    | A new recipe, To try.                                     | the recipe      |
| `replaced` | An untouched saved recipe was updated from the page.      | the recipe      |
| `kept`     | Already saved, or changed by a person; nothing was saved. | the recipe      |
| `asked`    | Already saved and changed; a To fix item asks what to do. | the To fix item |
| `to_fix`   | No recipe found; the link and text are in To fix.         | the To fix item |
| `failed`   | An error, or more than 10 minutes in `working`.           | **Try again**   |

### Response changes

Every response keeps `version`, `ok`, and `summary`, so the Shortcut is unchanged. New fields: `share_id` and `state`. A new status: `202` with `result: "working"`. Errors before the record (400, 401, 403, 404, 405, 413, 429) are unchanged and write no share row.

## Data

One new table, or a share kind on the import log ([Import log](import-log.md)); the builder picks one and says why. The import log today records only shares that saved or replaced a recipe; a share record must also cover `working`, `to_fix`, `asked`, `kept`, and `failed`.

Rules:

- Row-level security: members read; only security definer functions granted to `service_role` (the function) and to members (**Try again**) write. Follow the grant rules in `AGENTS.md` (rules 5 and 6).
- The copied text is untrusted. The Import page shows only the host name and the state, never the text; the To fix item keeps the text as today. See [Connector threat model](connector-threats.md).
- Keep shares for 30 days. A recipe or To fix item that a share made is not deleted with the share.
- The household reset ([Reset](reset.md)) deletes shares.

## The Shortcut

No change. It posts the link and the clipboard, reads `summary`, and shows it. The build steps are in [Add recipes](add-recipes.md#build-the-shortcut).

## Build

Owner session A (the `recipes` function, the database, and the Import page). The design and the Shortcut docs belong to session B.

1. #525: share record and the Import page list (database, web app).
2. #526: time limit and background work in the `recipes` function, with the share states (after #525).
