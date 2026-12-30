# Import log

Every import run is logged, and a person can undo one run. This page covers the log, the undo rules, and the tables and functions behind them.

Issue: #378 (part 1). The code is in `apps/web/lib/import-log/`, `apps/web/app/(app)/import/log/`, and the importers named below. The database is in `supabase/migrations/20261126070000_import_runs.sql`. The catalog cleanup page is part 2; see [Ingredient catalog](ingredient-catalog.md#catalog-cleanup).

## The log page

The page is `/import/log`, linked from Import. Admins and editors see it. It lists the newest 50 runs, and the run a link asks for with `?show=`. A background import that has not finished says so, and cannot be undone while it runs. Each run shows its source (Link, Paprika file, Instagram collection, Shared link), the date, who ran it, and the counts: recipes added, and recipes replaced. "Undo this import" opens a confirm step on the same page. It says what pressing the button deletes (recipes, planned meals, cooked meals, catalog ingredients). The recipes that changed since the import are listed with a tick box each.

## What a run is

| Importer                       | One run is                                                                                                                               |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Link (Import, then the editor) | One save of the prefilled editor. A replace from the "already saved" panel is a run of its own, and only logged when it wrote something. |
| Paprika file                   | One pass over a file. The review pass for edited recipes is a second run.                                                                |
| Instagram collection           | Every call of one press, in short calls of about 45 seconds that share one run id. The review pass is another run.                       |
| Add recipes, Send to Beryl     | One share that saved a new recipe, or replaced a saved one that nobody edited.                                                           |

The browser makes the run id (Paprika, Instagram) or the server does (link), so the batches of one run share one log entry. A recipe that an import wrote but did not change (`unchanged`) is not logged.

A replace is logged only for a recipe that an earlier logged run created. A recipe from before the log has no creating run, so replacing it is not listed.

Undoing a run while it is still importing is not safe to rely on: undo stamps the run, and a later batch of that run is then refused by `record_import_batch` (the run is undone), so its recipes stay unlogged. Wait for an import to finish before undoing it.

## Background imports

Issue: #522. A Paprika or Instagram import runs in the browser and can take minutes.

- **It does not hold the page.** The running import, its progress, and its result live in `components/import-runner.tsx`, a provider in the signed-in layout. The person can use other pages while it runs, and comes back to the same bar and summary. Elsewhere a small "Importing: 40 of 120" link leads back to Import. A link read is held the same way, so its result waits for the person.
- **One at a time.** A second Paprika or Instagram import is refused with a plain message. This is per open app, not per household.
- **Plain requests, not server actions.** Each step is a `POST /import/step`. Next runs server actions one at a time and drops the answer of one the person navigates away from. The route takes admins and editors, from this site only, and calls the same importer functions. When an import ends, one server action clears the browser's page cache.
- **The browser drives it.** The Paprika file and the Instagram export live only in the browser, so nothing on the server could read them later. `after()` and a cron job would not help, so neither is used.
- **A step goes on after its browser has gone.** One member takes one step at a time for each source: the server claims the run (`claim_import_step`) and frees it at the end, and a claim lapses after 70 seconds. A retry, "Carry on", or a fresh import that arrives meanwhile waits, and the page says so. A claim on another member's run is refused. Each importer also looks a recipe up again just before saving a new one.
- **Closing or reloading stops it.** The run row says how far it got. The next visit says that the import stopped and offers "Carry on". The tab that reloaded knows at once. Another screen treats a run with no news for 3 minutes as stopped, and until then shows its progress, asking every 5 seconds. With no run going, nothing asks.
- **Carry on, Paprika:** choose the same file again. A file with another recipe count or size is refused. No file name is kept. Places already read are skipped, except the last 15, which are sent again so that their pictures are not lost.
- **Carry on, Instagram:** no file is needed. The post addresses of an unfinished run are stored in `import_runs.pending_links`. They are small (under 250 KB at the 5,000 limit, usually a few KB), and are only public post addresses in one fixed form: no captions, no names, no file. They do show what is in a private collection, and admins and editors can read the row, as they can read the recipes made from it. They are cleared when the run finishes or is undone, when its member is removed (by a trigger on `members`), when the same member starts another Instagram run, and, for every member, 30 days after the last progress (checked when any run starts).
- **Only the member who started a run can carry it on.** When a run can no longer be carried on (its stored links are gone, or nothing is left to read), the summary stays and stops offering it.
- The review pass for edited recipes is a run of its own with no progress. If it stops, choose Replace again.
- A summary after "Carry on" counts only the part read that time. The run's own counts cover the whole run.

### Recent runs on Import

Under each section (link, Paprika, Instagram) the page lists that source's 5 newest runs: date, state, saved, to fix, and failed, with a link to the run in the log, then "See all in the import log". Shares have no input on the page, so their runs show under "From your phone", only when there are some. That section is where the share list of [Add recipes: async shares](add-recipes-async.md) will go.

"To fix" and "failed" show only for runs that counted them (Paprika and Instagram, from #522 on). "To fix" is the number of saved recipes that had lines to check at import, not what is open now.

## Re-read titles (Instagram)

Issue: #508. The Instagram section of Import has a "Re-read titles" button. It reads the stored caption (`recipe_sources.content`, `source_kind = 'instagram'`) of each Instagram recipe again and sets a new title. It is an ordinary server action as the signed-in admin or editor, under row-level security: no definer function and no migration. The code is in `apps/web/lib/instagram/retitle.ts` and `retitle-db.ts`.

A recipe is retitled only when all of these hold:

- `reviewed_at` is null.
- Its title equals what the old reader gave the caption. The old reader is a frozen copy, `old-title.ts`, so a later change to the caption reader does not move it. A title a person typed, or any title that is not the old reading, is left alone.
- The new reader finds a recipe in the caption and gives a different, non-empty title.

The write sets only `title`, and checks the old title and `reviewed_at` again, so a recipe changed in between is skipped. The recipe is not marked reviewed. One press changes at most 300 titles, and the page then adds "Press again for the rest." The page says "Changed N titles." The stored caption is Markdown with escapes, which are taken out before either reader looks at it. The button is not tied to one run: it covers every unreviewed Instagram recipe in the household, and the title rule decides which change. It is not an import, so it writes no log entry and has no undo.

## Undo rules

- Undo deletes the recipes the run **created** and that nobody changed since. A recipe has one creating run.
- A recipe is **changed since** when it was edited (the rule of #334, `isEdited`: a later editor save, a correction, or a fixed line), or when a later run replaced it. A status change or a cooked log is not a change.
- Changed recipes are listed and kept, unless the person ticks them.
- Recipes the run **replaced** are never restored. The page says "replaced, cannot be undone". There are no snapshots.
- Undo works on any run, in any order. `import_run_recipes.last_run_id` is the run that last wrote a recipe. A later replace moves it on the creating run's row, which is how undo sees it.
- A deleted recipe takes its lines, planned meals, cooked meals, grocery links, and To fix items with it (the existing cascades). Its picture files are deleted after the rows are gone.
- Catalog ingredients that the run recorded are deleted too, when nothing else uses them: no remaining recipe line, alias, preference, or grocery row. Starter entries and entries another recipe uses stay.
- The confirm step counts planned and cooked meals for the untouched recipes only. Ticked recipes are deleted with theirs too.
- Undo is one database transaction. A run may be undone again while a created recipe of it is still in the book.

### Catalog ingredients in the log

Today no importer creates a catalog entry: they only match. Entries come from "New ingredient" in To fix. So a run's list is usually empty. The log records an entry when it was created at or after the recipe that uses it (per recipe, not per run). Entries a person adds later in To fix are not recorded. The catalog cleanup page (part 2) is for those.

## Source data

A recipe's source data (`recipe_sources`, see [Recipes](recipes.md#source-data)) has a foreign key to `recipes` that cascades on delete. Undo deletes recipes, so it removes their source rows with them, and `undo_import_run` did not change. A changed recipe that undo keeps keeps its source.

## Tables

| Table                    | Holds                                                                                                                                   |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `import_runs`            | One row per run: source, a host label, who, when, the undo stamps (`undone_at`, counts), and the progress of a background run.          |
| `import_run_recipes`     | A recipe the run `created` or `replaced`, with `last_run_id`. `recipe_id` becomes null when the recipe is deleted, so counts stay true. |
| `import_run_ingredients` | The catalog entries the run recorded.                                                                                                   |

All three have row-level security. Admins and editors read them. Nobody writes them directly: every write goes through the definer functions below, so a log row cannot be forged for a recipe a run never made. `anon` and `service_role` have no rights on the tables.

## Functions

| Function                                               | Mode    | Who                             | Does                                                                                                                                                                                                                                                              |
| ------------------------------------------------------ | ------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `record_import_batch`                                  | definer | `authenticated` (admin, editor) | Logs one batch, into the caller's own open run. A created recipe must be under ten minutes old with no creating row; a replaced one must have a creating row and have been written in the last ten minutes. Called by the importers' server actions, best effort. |
| `start_import_run`                                     | definer | `authenticated` (admin, editor) | Starts a tracked Paprika or Instagram run, or carries on the caller's own unfinished one.                                                                                                                                                                         |
| `report_import_progress`                               | definer | `authenticated` (admin, editor) | Moves the caller's own run forward after a batch and adds its counts, once.                                                                                                                                                                                       |
| `stop_import_run`                                      | definer | `authenticated` (admin, editor) | Marks the caller's own running run as stopped.                                                                                                                                                                                                                    |
| `claim_import_step`, `release_import_step`             | definer | `authenticated` (admin, editor) | Let one step go at a time for the caller and source.                                                                                                                                                                                                              |
| `import_run_preview`                                   | definer | `authenticated` (admin, editor) | The confirm step's numbers.                                                                                                                                                                                                                                       |
| `undo_import_run`                                      | definer | `authenticated` (admin, editor) | Undoes a run in one transaction. Returns the removed recipe ids.                                                                                                                                                                                                  |
| `recipes_record_import`                                | definer | `service_role` only             | For the Add recipes Edge Function: checks the device, logs a recipe made in the last ten minutes.                                                                                                                                                                 |
| `import_run_state`, `import_run_removable_ingredients` | definer | nobody (owner)                  | Internal. `import_run_state` is the one definition of "changed since".                                                                                                                                                                                            |

Undo is a definer function because it writes the undo fields, which no API role may write, and deletes across recipes and the catalog. It checks `current_member_role()` itself. Every function revokes execute from `public` and `anon` and grants exactly the roles above.

## Tests

`packages/db/src/import-runs.test.ts` covers access, recording, each undo rule (including an older run undone after a newer one), the catalog rules, and `recipes_record_import`. `import-run-progress.test.ts` covers the progress functions. The pure helpers have tests beside them in `apps/web/lib/import-log/`.
