# Real structures

These pages are anonymized copies of the JSON-LD on real recipe pages. They are test input for the recipe extractor. Issue: #50.

Each page was made by `tools/fixture-capture`. See `docs/fixture-capture.md`.

- The keys, nesting, `@type` values, numbers, booleans, ISO durations, and the way the script blocks were embedded are real.
- Every word is made up. Every address is `https://example.com/...`. Every ingredient string is filler.
- Digits in prose are `0`. A time that was not an ISO duration (for example `30 minutes`) became filler, so the extractor cannot read it.
- A block that was not valid JSON in the original is masked: letters became `x`. Pages 01 and 07 hold one such block (a breadcrumb list with a trailing comma). The extractor skips it.
- The files are numbered in shuffled order. The number does not show where a page came from.

Do not edit these pages by hand. Do not add a title, a site name, or any text from a real page. If the extractor fails on one, record an expected failure in `src/recipe-import/real-structures.test.ts`. Do not change the page to make it pass.
