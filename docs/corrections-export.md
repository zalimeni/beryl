# Corrections export

This page explains how corrections made in the app become test fixtures in the repo. Issue: #85.

A workflow reads new corrections from this deployment's database. It writes them as fixture files and opens a draft pull request. Nobody copies anything by hand. The workflow runs only when an owner starts it: open the **Actions** tab, choose **Export corrections**, and press **Run workflow**. There is no schedule, because the pushed branch holds line text, and nothing should be pushed until someone chooses to.

- Workflow: `.github/workflows/export-corrections.yml`
- Tool: `tools/corrections-export/`
- Migrations: `supabase/migrations/20261115090000_fixture_export_login.sql`, `supabase/migrations/20261129203000_fixture_export_import_fixes.sql`
- Output folder: `packages/core/testdata/ingredients/`

See [Parsing corrections](corrections.md) for how the app records corrections.

## What leaves the database, and what never does

The export reads one view, `fixture_export_lines`. It sees only rows marked `exportable`. A recipe with "Keep this recipe's lines out of shared test data" turned on gives no rows.

From each row it takes the line text, what the parser read, the corrected reading, the kind, the parser version, the flag reasons, and the UTC date.

These never leave the database: ids, the person, the recipe, recipe titles, exact times, and every other table.

The files in the repo keep no dates per line and no order. Lines are sorted by a keyed hash of their text, so the order says nothing about when a line came in. The state file keeps one date: the newest day exported.

**Turning the privacy switch on later does not remove lines that are already in the repo.** Remove those lines by hand in a pull request.

## The files

| File                          | What it holds                                                            |
| ----------------------------- | ------------------------------------------------------------------------ |
| `corrections-tune.json`       | The tuning share: about 80 percent of lines. Readable. Tune on it.       |
| `corrections-blind.json`      | The blind share: about 20 percent. Never read it. Never tune on it.      |
| `corrections-unlabelled.json` | Lines with no known right reading, and what the parser read. Not scored. |
| `corrections-synonyms.json`   | Synonym candidates: item text, ingredient name, and a count.             |
| `corrections-state.json`      | The newest date exported, and counts. Nothing else.                      |
| `generated-blind-hashes.json` | The SHA-256 of `corrections-blind.json`. The fixture test checks it.     |
| `corrections-report.md`       | The last report. It is also the pull request body. Counts only.          |

The tool writes these files and nothing else. Prettier skips them (see `.prettierignore`), so the blind file's bytes, and so its hash, never change after the tool writes them.

### Shared import fixes

"Share these fixes" in the app stores a `feedback` row of kind `import_fixes` (see [Feedback](feedback.md#import-reports), #470). Its payload holds the recipe's corrections: the same fields as `parse_corrections`. The export reads them through the view `fixture_export_api.fixture_export_import_fixes`, one row per correction. A row has the six correction keys, the UTC day of the correction, and the UTC day it was shared. No id, sender, recipe, note, source text, or time of day is in it, and the role cannot read `feedback` or `recipes`. A row appears only when the feedback is about a recipe, is not dismissed, and the recipe is not set to stay out of shared test data. The view runs with its owner's rights, so row-level security does not apply to it; it sits in its own schema, which only `fixture_export` can use. See [Architecture](architecture.md).

Each row goes through the same checks, the same 80/20 rule, the same merge rules and the same report counts as any other row, so a shared fix reaches a blind set only by the hash of its text, and the export never reads or prints a blind line. The payload is untrusted, so every field is checked again.

- **Add-only.** A shared fix is dropped when its line is already in a generated file or in this run's corrections. A shared fix cannot say whether it is newer than a reading that is already known, so it never replaces one. Among shared fixes of one line, the newest correction day wins.
- **Its own date mark.** `newestFeedback` in `corrections-state.json` is the newest shared day read, and the next run starts the day before it. When it is null (first run, or a state file from before this feature), the export reads every shared fix once. `newestExported` moves with corrections only.
- **Caps.** At most 5000 shared corrections a run. The report says when the cap is reached.
- **A missing view** (the migration is not applied) is skipped, and the report says so. A view that is there but refused is an error, not a skip.

### The 80/20 rule

`shareOf` in `packages/core/src/ingredients/eval/split.ts` decides the share. It normalises the cleaned line (trim, single spaces, lowercase) and takes its SHA-256. It reads the first four bytes as a number from 0 to 1. Below 0.8 is tuning. The rest is blind. The rule looks at one line only, so a line never moves when other lines come or go. The older 50/50 rule (`halfOf`) is unchanged.

`corrections-blind` is blind like `real2-blind`. The eval prints counts only for it. `--failures corrections-blind` needs `--unblind`, and that ends its blind status. The report shows only counts for it.

### How each kind becomes a fixture

| Kind                 | Where it goes            | What is asserted                                                                      |
| -------------------- | ------------------------ | ------------------------------------------------------------------------------------- |
| `confirmed_right`    | tune or blind            | Everything, from what the parser read. The person said it was right.                  |
| `fixed_reading`      | tune or blind            | Quantity, upper quantity, unit, and note, from the fix. Not the item.                 |
| `matched_ingredient` | tune or blind            | Quantity and unit, from the parser, where the stored line still agrees. Not the item. |
| `new_ingredient`     | tune or blind            | The same as `matched_ingredient`.                                                     |
| `reported_wrong`     | `corrections-unlabelled` | Nothing. The line waits for a labelling round.                                        |
| `line_edited`        | `corrections-unlabelled` | Nothing.                                                                              |

A fixed reading has no item text. The app stores the ingredient's name, not the item words. So the fixture lists its asserted fields in `assert`. The eval scores only those. **Line right** on such a line means every asserted field among quantity, unit, and item is right. Note and package size stay informational columns, as on every set. On these lines, `item` is what the parser read, kept for reference. `ingredient` is the name the person chose. Neither is scored.

A matched line where nothing is left to assert goes to the unlabelled file.

Each fixture has `shape` set to its kind and `source` set to `app`.

### Synonym candidates

For `matched_ingredient` and `new_ingredient`, the parsed item and the chosen name form a pair, such as `plain flour` and `flour`. Pairs that differ go to `corrections-synonyms.json` with a count. Nothing is added to any seed list. A person decides.

Pairs come from the tuning share only. A pair from a blind line would show what the parser read on that line. The report counts the blind pairs it left out.

### Unlabelled lines

Reports and line edits have no right answer yet. They go to `corrections-unlabelled.json` with the text, the kind, and what the parser read. A later labelling round can label them. Anyone who labels them has read them, so put labelled lines in a tuning set.

## How a run works

1. The first job checks whether the secret `FIXTURE_EXPORT_DATABASE_URL` is set. If it is not, it prints one notice and the run ends with success. Nothing else runs.
2. If an export pull request (`zalimeni/corrections-<number>`) is still open, the run stops with a notice. One at a time keeps the state file in order.
3. The tool needs the secret `FIXTURE_EXPORT_DATABASE_CA`. Without it, it stops with an error before it connects. It connects with TLS and checks the server's certificate and host name against that CA. It refuses any login except `fixture_export`. It opens one read-only transaction with a 20-second statement timeout and checks that it is really `fixture_export`.
4. It reads rows from the day before the newest exported date onward. The one-day overlap catches rows made late on that day. It reads at most 5000 rows a run.
5. It checks and cleans each row. It drops a row with an address (a web address, a domain, or an email), a row with a phone number (seven or more digits in one run, split only by single spaces, dots, dashes, brackets, or a leading `+`; quantities and times such as `2 x 400 g tins` or `bake 180-200` stay), a line over 300 characters, a note over 300, or a value of the wrong type. It strips control and invisible characters with `cleanTextLine` from `@beryl/core`. Row text never reaches a shell command.
6. It merges the rows. See the rules below.
7. If nothing changed, it writes nothing, and no pull request opens.
8. Otherwise it writes the files. The workflow then runs `pnpm lint`, the core typecheck, and the core tests. A failure stops the run before anything is pushed.
9. It commits only the files above to `zalimeni/corrections-<run number>`, pushes, and opens a draft pull request with the report as its body.

### Merge rules

- A line already in a hand-labelled set (`dev`, `real2-tune`, and so on) is dropped. Case and spaces do not matter.
- Repeats in one batch, exact or case-only, become one line.
- The most recent correction of a line wins. On the same day the view has no time, so this order decides: fixed reading, new ingredient, matched ingredient, confirmed right, line edited, reported wrong. So "report, then fix" keeps the fix.
- The winner replaces what an earlier export wrote for that line. The share comes from the text, so a replaced line stays in its share. A later report moves a line to the unlabelled file. A later fix moves it from there to a scored set.
- Rows from the overlap day give the same result again, so they change nothing.

The report counts each case.

### The report

The report is markdown with counts only. It never shows a line, a reading, or any text from a row. Its labels come from closed lists: kinds, flag reasons, failure classes, and set names. So row text cannot add links, images, or mentions to the pull request.

It shows rows by kind, rows dropped and why, rows by parser version, flag reasons at the time of the correction, new lines per set, duplicates, conflicts, and synonym candidates. It runs the eval on both sets with the current parser. It shows the wrong lines by failure class and by flag reason. The blind share also gets the counts-only blind summary. If the eval fails, the report says so, and the run goes on.

### Floors

The two sets have no regression floor in `accuracy.test.ts`. A floor may be added to `corrections-tune` once it has 200 confident lines (`MIN_LINES_FOR_FLOOR`). A test refuses a floor on a smaller generated set, or on any blind set. The export never adds a floor, so an export cannot break CI that way. The report says when the threshold is reached.

The two sets are also left out of the results tables in [ingredient-parsing.md](ingredient-parsing.md). Run them by name:

```bash
pnpm --filter @beryl/core eval --set corrections-tune,corrections-blind
pnpm --filter @beryl/core eval --set corrections-tune --failures corrections-tune
```

## The export login

The migration adds the role `fixture_export`. It cannot log in until you set a password.

It can:

- use the `public` schema;
- select from `public.fixture_export_lines`;
- select `original_text`, `parsed`, `corrected`, `kind`, `parser_version`, `flag_reasons`, `created_on`, and `exportable` from `public.parse_corrections`, on exportable rows only. The view needs these, because it runs with the reader's rights.

- use schema `fixture_export_api` and select from `fixture_export_api.fixture_export_import_fixes`, the shared import fixes.

It cannot:

- select `id`, `recipe_id`, `recipe_ingredient_id`, `created_by`, or `created_at`;
- read any other table or view, in `public` or in `auth`;
- insert, update, delete, or truncate anything;
- create anything in `public`;
- run any function in `public`.

Every session starts read-only, with a 30-second statement timeout and a 60-second idle timeout. At most 3 sessions can be open. A session can change these settings for itself, so they are a safety net. The grants are the real limit.

## One-time setup

Do these steps once, after the pull request with the migration is merged. You can do them on a phone. Every value in angle brackets is a placeholder.

1. **Make a password.** Use your password manager to make a random password of 32 or more characters, with letters and digits only. With no symbols, it needs no changes inside a connection string. Keep it open; you need it in steps 2 and 4.

2. **Turn on the login.** Open your project in the Supabase dashboard. Open **SQL Editor** in the left menu (on a phone, open the menu first). Start a new query. Paste this, with your password in place of `<PASSWORD>`, and press **Run**:

   ```sql
   alter role fixture_export with login password '<PASSWORD>';
   ```

   It should say "Success. No rows returned". Then delete the query from the editor's list, so the password is not kept there.

3. **Copy the pooler connection string.** In the dashboard, open your project and press **Connect** at the top of the page. Choose **Session pooler**. Copy the connection string. It looks like this:

   ```text
   postgresql://postgres.<PROJECT-REF>:[YOUR-PASSWORD]@aws-<N>-<REGION>.pooler.supabase.com:5432/postgres
   ```

   Use the pooler, not the direct connection. GitHub's runners use IPv4. The direct connection is IPv6 only, unless the project has the paid IPv4 add-on. The shared pooler works over IPv4 on every plan. Copy the host exactly. The number after `aws-` is not part of the region, so you cannot guess it.

4. **Change the string for the export login.** Make three edits in a notes app:
   - Change the user name: replace `postgres.` at the start with `fixture_export.`. Keep the project ref after the dot. The pooler needs the form `<role>.<PROJECT-REF>`.
   - Replace `[YOUR-PASSWORD]`, brackets included, with your password.
   - Add `?sslmode=require` at the end.

   The result looks like this:

   ```text
   postgresql://fixture_export.<PROJECT-REF>:<PASSWORD>@aws-<N>-<REGION>.pooler.supabase.com:5432/postgres?sslmode=require
   ```

   The tool always uses TLS and always verifies the server, whatever the string says (step 6 adds the certificate). Query parameters are ignored.

5. **Add the GitHub secret.** On GitHub, open the repository. Go to **Settings**. In the **Security** part of the side menu, choose **Secrets and variables**, then **Actions**. Open the **Secrets** tab. Press **New repository secret**. For **Name**, type exactly `FIXTURE_EXPORT_DATABASE_URL`. For **Secret**, paste the string from step 4. Press **Add secret**. If your phone browser hides **Settings**, switch the browser to the desktop site.

6. **Add the server's CA certificate.** The tool needs this to run. It checks the server's certificate and host name against it, so nobody on the network path can read the rows. Download the CA certificate from the Supabase dashboard: **Database Settings**, section **SSL Configuration**. Open the file as text and copy all of it, from `-----BEGIN CERTIFICATE-----` to `-----END CERTIFICATE-----`. Add a second repository secret named exactly `FIXTURE_EXPORT_DATABASE_CA` with that text, as in step 5. Without it the tool stops with an error before it connects.

7. **Let Actions open pull requests.** On GitHub, open the repository **Settings**. In the side menu, choose **Actions**, then **General**. Under **Workflow permissions**, tick **Allow GitHub Actions to create and approve pull requests**. Press **Save**. If you cannot change it, an organization setting may control it.

8. **Run it once by hand.** Open the **Actions** tab. Choose **Export corrections**. Press **Run workflow**, keep the `main` branch, and press **Run workflow** again. When it ends:
   - "No new corrections. Nothing to open." means it worked and there was nothing new.
   - A new draft pull request means it worked and found corrections.
   - `export failed (28P01)` means the password or user name is wrong. Check steps 2 and 4.
   - `FIXTURE_EXPORT_DATABASE_CA is not set` means step 6 is missing or the secret is not a PEM certificate.
   - A connection error code (such as `ENOTFOUND` or `CONNECT_TIMEOUT`) means the host or port is wrong. Check step 3. A certificate code (such as `SELF_SIGNED_CERT_IN_CHAIN`) means the CA in step 6 is not the one for this project.

9. **Run the checks on the pull request.** A pull request opened by the workflow token does not start checks by itself. They wait for approval. Open the pull request and approve the waiting runs.

### Check what the login can reach

Run this in the SQL Editor. It should list exactly `fixture_export_api.fixture_export_import_fixes`, `public.fixture_export_lines` and `public.parse_corrections`:

```sql
select n.nspname || '.' || c.relname as readable
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname not in ('pg_catalog', 'information_schema')
  and (has_table_privilege('fixture_export', c.oid, 'select')
       or has_any_column_privilege('fixture_export', c.oid, 'select'));
```

This one should list nothing. If it lists functions in a schema that Supabase manages (for example `extensions`), read what they do before you go on:

```sql
select p.oid::regprocedure as callable
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname not in ('pg_catalog', 'information_schema')
  and has_schema_privilege('fixture_export', n.oid, 'usage')
  and has_function_privilege('fixture_export', p.oid, 'execute');
```

## Rotate or revoke the login

To change the password, run step 2 again with a new password. Then update the secret: open it as in step 5 and press **Update**. Changing a password causes no downtime.

To turn the login off:

```sql
alter role fixture_export with nologin;
```

Also delete the `FIXTURE_EXPORT_DATABASE_URL` and `FIXTURE_EXPORT_DATABASE_CA` secrets. The workflow then ends with its notice. To turn it on again, run step 2.

## Settings for later

These repository variables change where the pull request goes. Set them under **Settings**, **Secrets and variables**, **Actions**, **Variables**.

| Variable                  | Default         | Meaning                              |
| ------------------------- | --------------- | ------------------------------------ |
| `CORRECTIONS_EXPORT_REPO` | this repository | Where the pull request opens.        |
| `CORRECTIONS_EXPORT_BASE` | `main`          | The branch the pull request targets. |

A deployment may want its corrections in a separate private repository, and promote reviewed fixtures to the code repository later. The workflow token works only in its own repository. So another repository needs its own token: a fine-grained personal access token or a GitHub App token, with **Contents: write** and **Pull requests: write** on that repository only. The workflow would also have to check out that repository. This is not built yet. The workflow refuses a different repository with an error.

## The open-source model

- An install's corrections stay in that install's database. They leave only through that install's own export login, into that install's own repository.
- A fork or a copy has no secret. GitHub does not pass secrets to forks. So the first job ends with its notice, and nothing is read or written. A fork also has Actions off until its owner turns them on.
- The export has no schedule. An owner starts it by hand.
- The code repository has no inbound channel. It never receives corrections from other installs. Nothing in it reads another install's database.
- Sharing a fixture with the code repository is a person's choice, made in a pull request.

## Limits

- The view has a date and no time. Two corrections of one line on one day are ordered by kind, not by time.
- The checks drop addresses and phone numbers. They cannot spot a personal name (for example "Grandma X's"), so read the draft pull request before it is merged, and make the repository public only after that.
- The export cannot see a row after it stops being exportable. It cannot remove lines from the repo by itself.
- Workflow code is not a control, because anyone who can change a workflow on a branch can edit it. The jobs declare `environment: fixtures`. Put `FIXTURE_EXPORT_DATABASE_URL` and `FIXTURE_EXPORT_DATABASE_CA` in that environment, with the owner as required reviewer, so GitHub releases them only after approval. Delete any repository-level copy. Each of the two jobs asks for approval. Until the secrets are moved, behaviour is unchanged. See "Forks" in `docs/testing.md`.
