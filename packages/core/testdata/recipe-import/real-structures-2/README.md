# Real structures, second batch

These pages are anonymized copies of the JSON-LD on real recipe pages. They are test input for the recipe extractor. Issue: #83. This is the second capture. The first batch is in `../real-structures/`.

Each page was made by `tools/fixture-capture`. See `docs/fixture-capture.md`.

- The keys, nesting, `@type` values, numbers, booleans, ISO durations, and the way the script blocks were embedded are real.
- Every word is made up. Every address is `https://example.com/...`. Every ingredient string is filler.
- Digits in prose are `0`. A time that was not an ISO duration (for example `30 minutes`) became filler, so the extractor cannot read it.
- The files are numbered in shuffled order. The number does not show where a page came from.
- Some script tags have no quotes around the `type` value. The extractor reads them.
- A few text fields look like an email address. They are made-up words, not real addresses.

Do not edit these pages by hand. Do not add a title, a site name, or any text from a real page. If the extractor fails on one, record an expected failure in `src/recipe-import/real-structures.test.ts`. Do not change the page to make it pass.
