# Fixture capture

This page explains the tool that collects real-world test data for the recipe import and the ingredient parser. Issue: #50. The code is in `tools/fixture-capture/`. The workflow is `.github/workflows/capture-fixtures.yml`.

## Why it exists

Hand-written fixtures prove little. We need real ingredient lines and real JSON-LD shapes. We must not copy other people's recipes. So the tool reads each page once and keeps only two things:

1. **Ingredient lines.** Each line is kept as written, with no link to its recipe.
2. **A structure page.** It has the same JSON-LD shape as the real page. Every word is made up.

The tool never stores the page, its title, its site, its author, its address, or its instructions.

## What the tool keeps and replaces

Kept as is:

- Keys, nesting, and the `@type` terms (`Recipe`, `HowToStep`, and so on).
- Numbers, booleans, and null.
- ISO 8601 durations such as `PT1H30M`.
- Strings that are only a number, such as `"4.8"`.
- Digits in yield strings (`6 servings`) and nutrition strings (`320 calories`). A short list of plain yield and unit words stays too. All other words are replaced.
- How the script blocks were embedded: their order, the attribute names on the `<script>` tag, comment or CDATA wrappers, pretty or compact JSON, and HTML-escaped JSON.
- Tag shapes and entity shapes inside strings (`<b>…</b>`, `&amp;`, `&frac12;`). The words inside the tags change.
- Line breaks, punctuation, and the case pattern of each word.

Replaced:

- Every other word with a made-up word of the same length. Every digit in prose becomes `0`.
- Every address with `https://example.com/` and a path of similar depth. The same address always gets the same replacement, so `@id` links still match. Only a short fragment such as `#recipe` is kept.
- Every ingredient string in the structure page. It becomes filler of the same shape.
- Attribute values on script tags (except `type`) and on tags inside strings.
- A block that is not valid JSON. Its letters become `x`. Digits and punctuation stay.

The ingredient lines file holds `raw` (the string exactly as the page gave it), `text` (the cleaned form from `@beryl/core`), `category`, and `style`. A line that holds `http` or `www.` is dropped. Lines are shuffled across all sources and exact duplicates are removed.

## Rules for fetching

- It reads `robots.txt` first. A page that it disallows is skipped. A failed `robots.txt` fetch means "disallowed". A 404 or 410 means "no rules".
- It asks for one page per entry. It takes at most 2 entries per host. It waits 4 seconds between requests.
- The timeout is 10 seconds. The size cap is 2 MB.
- It sends an honest user agent (`BerylFixtureCapture/1.0 …`) and no cookies.
- It follows at most 3 redirects, and only on the same site.
- It never logs an address, a host, a title, or page text. It logs an index, a category, and a status: `ok`, `robots-disallowed`, `fetch-failed`, `no-recipe`, `too-large`, `invalid-entry`, or `host-limit`.

## Outputs

The tool writes only this folder:

- `captured/ingredient-lines.json`
- `captured/structures/NN.html` (numbered after shuffling, so the number does not show the input order)
- `captured/summary.json` (counts by category and status)

## The URL list

The list is a JSON array of `{ "url", "category", "style" }`. A `category` or `style` is a short label such as `us-blog` or `soup`. Never use a site name.

**Never commit the list.** It lives in the repository Actions variable `FIXTURE_CAPTURE_URLS`. It is not a workflow input, because inputs show up in the run page.

GitHub prints the value of a variable in a step's `env` header in the run log. Two things keep the list private:

- A secret with the same name is masked in logs. The workflow prefers the secret when both exist.
- The job declares `environment: fixtures`. Put the secret `FIXTURE_CAPTURE_URLS` in that environment, with the owner as required reviewer, and delete any repository-level copy. Until it is moved, behaviour is unchanged. See "Forks" in `docs/testing.md`.
- Delete the workflow run after use. This also deletes its logs.

**Delete the variable (or secret) and the run when the capture is done.**

## How to run it

On GitHub:

1. Set the variable `FIXTURE_CAPTURE_URLS` to the JSON list.
2. Run the workflow "Capture fixtures" by hand. It can be started only after the workflow file is on the default branch.
3. The workflow runs the tool. It then checks that no output holds an address other than `https://example.com`, or `www.`. If the check fails, nothing is pushed.
4. It pushes the outputs to a new branch named `zalimeni/captured-fixtures-<run number>`.
5. Delete the variable and the run.

On your machine (for a small test):

```bash
pnpm --filter @beryl/fixture-capture capture path/to/list.json out-dir
```

Use a path outside the repository for the list. With no arguments, the tool reads `FIXTURE_CAPTURE_URLS` and writes `captured/`.

## Limits

- Only pages that have a Recipe in JSON-LD are kept. Pages with only HTML markup are `no-recipe`.
- The structure page keeps the shape of the data, not its meaning. A filler word cannot show how a real sentence reads.
- Ingredient lines are real text from real pages. They are short and factual. They are kept apart from their recipes. Do not add titles or links to them.
