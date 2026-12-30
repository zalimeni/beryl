# Add recipes

This page describes how a recipe link goes from the iPhone share sheet straight into Beryl, with no Safari and no sign-in. It gives the Shortcut build steps, the contract of the `recipes` Edge Function, what Beryl saves, the security checks, and how to deploy.

Issue: #252. A design for async shares, with every share listed on the Import page, is in [Add recipes: async shares](add-recipes-async.md). The older path, which opens the Import page in Safari, is in [Install](install.md).

## What happens

1. In Instagram, Safari, or any app, you press Share, then **Add recipes**.
2. The Shortcut reads the clipboard. If you copied a caption first, it goes along with the link.
3. The Shortcut posts the link, the clipboard text, and where the text came from to the `recipes` Edge Function with a device token.
4. Beryl reads the recipe and answers with one line. The Shortcut shows it in a notification.

What Beryl does with the link:

- **An Instagram post or reel link.** Beryl drops the query and fragment (`?img_index=3`, `?igsh=...`), so one post has one address, `https://www.instagram.com/p/<code>/` or `/reel/<code>/`. It fetches the public post and reads the caption, the same way as the Instagram import. Instagram often shows a sign-in page instead. Then Beryl reads the copied text, but only when the text belongs to this post: it has this post's link (the `/p/` or `/reel/` form, with or without `?igsh=` and the like), or the request says the text is the shared input and not the clipboard (`text_source` is `share`). Any other text might be left over from something else, so it is never saved as this post's recipe. It goes to To fix with the link.
- **Any other link.** Beryl runs the normal URL import: it fetches the page with the same guards and reads its recipe data. The copied text is never used to save a recipe from such a link. If the page has no recipe, or cannot be fetched, the link and the text go to To fix.
- **A recipe is found.** Beryl saves it as To try, not reviewed, with the link as its source. Its ingredient lines are read and matched like any import. A page that shows only a preview gets the same "may be incomplete" flag as the URL import.
- **The link is already saved, and nobody has edited the recipe.** Beryl reads the page again and replaces the saved recipe with it, so fixes to the reader reach recipes shared earlier. See "Sharing a saved link" below.
- **The link is already saved, and the recipe has been edited.** Beryl keeps it and adds a To fix item, "Imported again; replace?", with Replace and Keep mine. It reads the page only to fingerprint it (below); nothing is saved from it. After Keep mine (`detail.resolution = "kept"`) and an unchanged page, no item is filed and the answer is "already saved" (`recipes_ask_replace` returns `reason: "kept"`).
- **An Instagram post that is already saved.** Beryl never replaces it from a share and adds no To fix item: the caption may come from text the device sent, not from the post. It says the post is already saved.
- **The page cannot be read now, or shows only a preview.** A saved recipe is left as it is, and Beryl says it is already saved.
- **No recipe is found, or the text does not belong to the post.** Beryl adds a "To fix" item with the link, a reason code, and the copied text, so nothing is lost. Only one open item is kept per link, and per Instagram post. See [Why a post failed](#why-a-post-failed).

The notification lines:

| Result        | Notification                                                                                |
| ------------- | ------------------------------------------------------------------------------------------- |
| Saved         | `Beryl: saved "<title>" to try.`                                                            |
| Already saved | `Beryl: "<title>" is already saved.`                                                        |
| Replaced      | `Beryl: updated "<title>" from the page.`                                                   |
| Asked         | `Beryl: "<title>" is already saved, and you have changed it. Replace or keep it in To fix.` |
| To fix        | `Beryl: no recipe found. The link is in To fix.`                                            |

## Why a post failed

The To fix item for an Instagram post keeps the caption (`detail.caption`, cleaned and cut to 5,000 characters) and says why:

| Reason              | Summary on the item                                                |
| ------------------- | ------------------------------------------------------------------ |
| `recipe-by-message` | `The post offers the recipe by message only.`                      |
| `recipe-in-images`  | `The recipe may be in the pictures. Open the post to copy it in.`  |
| `recipe-not-parsed` | `A shared post mentions a recipe, but we could not read one.`      |
| `no-recipe`         | `A shared Instagram post had no recipe we could read.`             |
| `login-wall`        | `Instagram asked for a sign-in, so the caption could not be read.` |
| `no-caption`        | `The page had no caption we could read.`                           |

- An offer by message wins over every other reason. Then the reason of the post's own caption, when it was read. Then the reason of the copied text.
- `recipe-in-images` replaces `no-recipe` and `recipe-not-parsed` when the shared link has `img_index`, which Instagram adds for a post with several pictures. A link without it keeps the caption reason. Beryl does not count the pictures on the page.
- A second share of the same post, in any link form, reuses the open item. It adds a missing caption or copied text, and changes the reason when it knows more.

**Add from a link**, also reached by the [Safari Shortcut](install.md#send-a-recipe-link-from-safari), reads a post the same way and says the same reason on the Import page. A readable recipe opens in the editor, and a caption with no recipe and one other link imports that page (see [Import from Instagram](recipes.md#import-from-instagram)). Its To fix item has `source: "instagram"` and the caption; an open item for the post, in any form of its address, is not repeated.

Both paths take `/p/`, `/reel/`, `/reels/`, and `/tv/` addresses. A `/share/...` link is first followed by the guarded page fetch to the post it redirects to; one that ends on Instagram's sign-in page uses the post named in its `next` value, or else gives `login-wall`; one that leads anywhere else is read as a web page. A post saved earlier with a query in its address is found by both. In the `recipes` function a share link names no post until it is followed, so `recipes_save_recipe` finds the saved post by its code and keeps it. When the caption of a saved post behind a share link cannot be read, a To fix item is still added.

## Sharing a saved link

The rule is the one of the import replace (owner rules of 22 Nov, issue #334): a re-import fixes recipes imported earlier, and never overwrites work a person did.

- **Edited** means the rule of `isEdited` in `apps/web/lib/recipes/import/replace.ts`: an editor save after the first (`reviewed_at` later than `created_at`), a `parse_corrections` row for the recipe, a line with `fixed_at`, or `edited_at` set (the [connector](connector.md) added or changed it, which never marks it reviewed). In SQL it is `recipe_is_edited()`, which matches `import_run_state()` of the import log. A status change, a plan entry, or a cooked log is not an edit. A recipe saved once in the editor (a link import) is not edited, so a share replaces it too.
- **Untouched** recipes are replaced in place through `recipes_replace_recipe`, with the keep rules of `mergeForReplace`. The title, source name and address, servings, active time, method, and ingredient lines come from the page (the lines are matched with the current catalog, so their To fix flags are refreshed). The id, notes, status, role, unattended time, tags, courses, privacy switch, and picture stay. The save is the ordinary `save_recipe` with the same id and `reviewed` off, so the replace is not itself an edit and records no correction. When the page gives the same values, nothing is written and `updated_at` does not move (the answer is "already saved").
- **The source** (`recipe_sources`) is stored again with the page just read, kind `shared`, in the same database call.
- **The import log** gets a run of its own, source `shared`, with the recipe as `replaced`, only when the replace wrote something and an earlier logged run created the recipe. The creating run then shows the recipe as replaced later, as for the other importers. A recipe from before the log is replaced and not logged.
- **Edited** recipes are not touched. `recipes_ask_replace` adds an open `import_again` To fix item for the recipe (one per recipe) with `detail` = `{url, reason: "imported-again", source: "share"}`. Both functions take the addresses the share matched and refuse a recipe that is not saved with one of them (P0002). The item keeps the address the recipe is saved with, never one the caller sent. **Keep mine** resolves the item. The share sends a fingerprint of the recipe fields it read (SHA-256 of title, source name, servings, active time, steps, and ingredient text; `recipeReadingHash()` in `draft.ts`) as `page_hash`, and the item stores it in `detail.page_hash` (#432). A later share of the same address files a new item only when its fingerprint differs from the one on the most recent item resolved with Keep mine. With no fingerprint (the page cannot be read, shows a preview, or the item is older than this change) an item is filed as before. **Replace** asks again, then reads the page again on the server, from the address the recipe is saved with now and the item's recipe (nothing else comes from the browser), replaces the recipe as the link import's Replace does, stores the source, logs the run, and resolves the item.
- A share replace that wrote something, of a recipe with no picture, asks for one: the picture is fetched when an editor next opens the recipe (see [A picture asked for by a share](recipes.md#a-picture-asked-for-by-a-share)).
- A replace that overlaps a person's line fix in To fix (which saves no recipe row) can overwrite that fix. The window is the length of one database call, and a fixed line is kept by `save_recipe` when its text is unchanged. It is accepted.
- The check runs twice: `recipes_begin` reports `edited` so an edited recipe costs no fetch, and `recipes_replace_recipe` checks again under a row lock, so a save made in the meantime wins.

## Build the Shortcut

You need an Add recipes device token. An admin or an editor issues one in More, then Devices, and picks "Add recipes" under "Used for". A Grocery sync token cannot share. See "Who may share" below.

In the Shortcuts app, make a new Shortcut named **Add recipes**:

1. Open the Shortcut's details (the **i** button). Turn on **Show in Share Sheet**. Under **Share Sheet Types**, choose **URLs** and **Text** only.
2. Set **If there is no input** to **Stop and Respond**.
3. Add **Get Clipboard**.
4. Add **Get Contents of URL**:
   - URL: `<your-supabase-url>/functions/v1/recipes/v1/recipes`
   - Method: **POST**
   - Headers: `Authorization` = `Bearer <device token>`
   - Request Body: **JSON**, with three **Text** fields:
     - `url` = **Shortcut Input**
     - `text` = **Clipboard**
     - `text_source` = `clipboard` (type it as plain **Text**)
5. Add **Get Dictionary Value**: get the value for `summary` in **Contents of URL**.
6. Add **Show Notification** with **Dictionary Value**.

Replace `<your-supabase-url>` with the project URL and `<device token>` with the token. Never put either in the repo, an issue, or a chat. The token is a secret: anyone who has it can add recipes until the device is revoked (revoking deletes it).

From Instagram: if the post may be behind a sign-in wall, first press **...**, then copy the caption. Then press **Copy link** and paste it under the caption, so the copied text has the post's link. Then press Share, then **Add recipes**. Beryl saves from the copied text only when it has this post's link (or the request has `text_source` = `share`, see the contract), so old clipboard text is never saved as the wrong recipe. When it does not, the post goes to To fix with the text, and you can fix it there.

Owner test, not done yet: share a real Instagram post from the iPhone, and check the notification and the recipe. **Not confirmed.**

## Contract

One endpoint on the Supabase Edge Function `recipes`:

| Call    | Method | Path          |
| ------- | ------ | ------------- |
| Recipes | `POST` | `/v1/recipes` |

`v1` is the contract version. A change that breaks the Shortcut gets a new version.

### Request

```
Authorization: Bearer <device token>
Content-Type: application/json
```

```json
{
  "url": "https://www.instagram.com/p/<code>/",
  "text": "<copied caption>",
  "text_source": "clipboard"
}
```

- `url`: the shared link. When it is missing or blank, Beryl uses the first `http` or `https` link in `text`. When it holds words around a link ("Look at this https://..."), Beryl uses the first link inside it. The link must pass the URL import's rules: `https` (an `http` link is upgraded), no user name or password, no port, no IP address, and not a local name such as `localhost` or `*.local`.
- `text`: optional. Copied or shared text. Cut to 20,000 characters. It is read only for an Instagram post whose caption gives no recipe, and only when it belongs to that post (see `text_source`). It is always kept on a To fix item.
- `text_source`: optional, `share` or `clipboard`. Default `clipboard`, and any other value counts as `clipboard`. `share` says the text is the shared input itself and not the clipboard, which may be old. With `clipboard`, the text must have the post's link to be read. A page that is not Instagram never saves from the text, whatever this says.

### Response

Every response is JSON with `version`, `ok`, and a one-line `summary`. A success also has `result` (`saved`, `already_saved`, `replaced`, `asked`, or `to_fix`) and, for all but `to_fix`, `recipe_id`.

```json
{
  "version": 1,
  "ok": true,
  "result": "saved",
  "summary": "Beryl: saved \"Lentil soup\" to try.",
  "recipe_id": "<id>"
}
```

### Errors

| Status | `error`              | When                                                                                                                               |
| ------ | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `bad_request`        | The body is not a JSON object, or it has no acceptable link.                                                                       |
| 401    | `unauthorized`       | No token, a token of the wrong shape, an unknown token, or a revoked (deleted) device.                                             |
| 403    | `forbidden`          | The device is not a `recipes` device, or its issuer is no longer a member (SQLSTATE `BR403`). Any other permission error is a 500. |
| 404    | `not_found`          | The path does not end in `/v1/recipes`.                                                                                            |
| 405    | `method_not_allowed` | Not `POST`.                                                                                                                        |
| 413    | `too_large`          | The body is over 64 KB.                                                                                                            |
| 429    | `rate_limited`       | The device made 30 requests in the last hour. `Retry-After` is 3600.                                                               |
| 500    | `server_error`       | Anything else. The summary says to try again later. The log holds only a code.                                                     |

Every 401 looks the same, whatever was wrong with the token. No error repeats the link, the text, or anything from the page.

### Limits

| What                       | Limit                                                  |
| -------------------------- | ------------------------------------------------------ |
| Request body               | 64 KB                                                  |
| Link                       | 2,000 characters                                       |
| Copied text read           | 20,000 characters                                      |
| Copied text kept in To fix | 10,000 characters                                      |
| Requests per device        | 30 in a one-hour window                                |
| Page fetch                 | 8 seconds, 2 MB, 3 redirects, HTML                     |
| Recipe                     | The recipe editor's limits (see [Recipes](recipes.md)) |

## Who may share

The `recipes` function uses the devices in More, then Devices (`grocery_devices`). Each device has a purpose, picked when it is added and never changed. No token does both (#303):

| Purpose   | Label in the app | Grocery sync | Add recipes |
| --------- | ---------------- | ------------ | ----------- |
| `sync`    | Grocery sync     | Yes          | No (403)    |
| `recipes` | Add recipes      | No (401)     | Yes         |

Grocery sync is selected first in the picker, so a device made for the grocery Shortcut cannot add recipes unless the person adding it picks Add recipes.

A device works only while the member who issued it is a member now. So an Add recipes device stops at once when its issuer is removed, and works again if they are added back. Admins and editors may add devices. An editor sees and revokes only the devices they added; an admin sees and revokes every device. A device's purpose cannot be changed later. Revoke it and add a new one.

Until 21 Nov a device had a member role instead (`groceries` or `editor`, #268). The migration of #303 gave each `groceries` device the purpose `sync` and each `editor` device the purpose now called `recipes`. On 25 Nov that purpose got its present name, because the old name was ambiguous. The same migration renamed the database functions and the rate-limit table to match.

## Security

- **Device token.** The function checks the token's shape before it reads the body, then hashes it with SHA-256. Only the hash goes to the database, which finds the device by hash (see "Device tokens" in [Grocery sync](grocery-sync.md)). No code compares secrets, so no constant-time compare is needed. The function never logs a token, a header, a link, or shared text.
- **Purpose.** On every call, inside each function, the database checks that the device is a `recipes` device and that its issuer is a member now, and refuses it otherwise.
- **Order of checks.** Route, method, token shape, body size, then one database call that checks the device, its purpose and issuer, and the rate limit. Only after that does the function fetch a page.
- **Rate limit.** 30 requests per device per hour, in `recipes_rate_limits`. A refused request does not raise the count past the limit.
- **SSRF.** Pages are fetched with the URL import's guard, copied into `packages/core/src/recipe-import/url-guard.ts` and `fetch-page.ts`: https only, public names only, every resolved address checked (private, loopback, link-local, metadata, and other special ranges are refused), redirects followed by hand and checked again, 8 seconds, 2 MB, HTML only, no cookies and no credentials. The secret key is never sent to a page.
- **Residual risk: DNS rebinding.** As in the URL import, the name is resolved, checked, and then resolved again by `fetch`. Accepted for the same reason: only devices that a member issued can reach the fetch.
- **Name lookup.** The function resolves names with `Deno.resolveDns` (A and AAAA). If the lookup fails, the page is refused and the link goes to To fix. That `Deno.resolveDns` works on the hosted Edge Runtime is **Not confirmed**.
- **Untrusted text.** Page and clipboard text is read as data. Only the recipe fields read from it are saved. To fix keeps the copied text as a JSON string, which the To fix page shows as plain text. A title in a notification is cleaned of control and direction characters and cut to 80 characters.
- **Least privilege.** The secret key can call only the eight recipes functions and the grocery-sync functions for this purpose. Each takes the token hash and refuses without a valid device. The save function reads only six recipe keys, always saves as To try and not reviewed, and repeats the editor's limits.

## What Beryl stores

- A recipe, through `save_recipe`, the same save path as every import. With it, a `recipe_incomplete` To fix item when the page shows only a preview.
- With it, the recipe's source data (`recipes_save_source`): the reader view of the shared page, or the shared text of an Instagram post. Best effort, and a failure never changes the answer. See [Recipes](recipes.md#source-data).
- For a saved link: the replace above, or an `import_again` To fix item for an edited recipe.
- Or an `import_failed` To fix item with `detail` = `{url, reason, source: "share", text, caption}`. The link has no user name, password, or fragment, and an Instagram link has no query. `caption` is only for an Instagram post whose caption was read.
- `grocery_devices.last_used_at` on each accepted call.
- `recipes_rate_limits`: one row per device with the window start and the count. No API role can read it.

## How the parts fit

| Part                                                            | What it does                                                                                                                                       |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core/src/add-recipes/handler.ts`                      | The request handler: checks, reading, and responses. Pure; tested by Vitest.                                                                       |
| `packages/core/src/add-recipes/draft.ts`                        | Recipe limits, ingredient rows, and link variants.                                                                                                 |
| `packages/core/src/add-recipes/summary.ts`                      | Notification and To fix text.                                                                                                                      |
| `packages/core/src/recipe-import/url-guard.ts`, `fetch-page.ts` | The SSRF guard and guarded fetch, ported from the web app.                                                                                         |
| `supabase/functions/recipes/app.ts`                             | Builds the handler: the secret key, PostgREST calls, fetch, the name lookup.                                                                       |
| `supabase/functions/recipes/core/`                              | Generated copies of the core files. Do not edit.                                                                                                   |
| `supabase/migrations/20261121170000_capture_share.sql`          | The rate-limit table and the four functions.                                                                                                       |
| `supabase/migrations/20261125185310_rename_to_recipes.sql`      | The renames to `recipes`: the purpose, the table, and the functions.                                                                               |
| `supabase/migrations/20261129070000_share_replaces.sql`         | `recipe_is_edited`, `recipes_replace_recipe`, `recipes_ask_replace`, `import_again`.                                                               |
| `supabase/migrations/20261129201000_share_ask_hash.sql`         | `recipes_ask_replace` and its item helper take `page_hash`; Keep mine holds until the page changes.                                                |
| `supabase/migrations/20261230162800_share_failure_caption.sql`  | `recipes_record_failure` takes the caption and keeps one open item per Instagram post; `recipes_begin` and `recipes_save_recipe` find a saved one. |

### Shared code

The function runs the shared core code directly. Its files are copied into `supabase/functions/recipes/core/` by `pnpm --filter @beryl/core vendor:functions`, as for grocery-sync. The list is `ADD_RECIPES` in `packages/core/src/groceries/vendor/vendor.ts`. This keeps the function on the same reader, parser, and guard as the web app, needs no server-to-server secret, and keeps the web app out of the path.

The web app still has its own copy of the URL guard and the fetch in `apps/web/lib/recipes/import/`. The core copies pass the web copies' tests. Moving the web app to the core copies is a follow-up.

## Deploy

The function and its migrations do not go live at the same moment. An older function works with the newer `recipes_record_failure`, because `caption` has a default. A newer function on an older database gets `PGRST202` and records the item again without the caption.

The function is declared in `supabase/config.toml` with `verify_jwt = false`, so the GitHub integration deploys it on merge. The Shortcut sends a Beryl device token, not a Supabase JWT, so the gateway check would refuse every call. The function checks the token itself.

The function reads `SUPABASE_URL` and the secret key (`SUPABASE_SECRET_KEYS`, else `SUPABASE_SERVICE_ROLE_KEY`) from the Edge Function environment. Supabase sets them. No other secret is needed.

To deploy by hand: `supabase functions deploy recipes --no-verify-jwt`.

Check after deploy: a request with no token gets 401.

```bash
curl -s -X POST "<your-supabase-url>/functions/v1/recipes/v1/recipes" -d '{}'
```
