# Ingredient parsing

This page explains how Beryl turns ingredient text into data. The code is in `packages/core/src/ingredients/`. The idea came from the spike in [spikes/ingredient-parser.md](spikes/ingredient-parser.md).

Issues: #12 (the parser), #50 (real-line measurement), and #77 (round 2, the fixes for the failure shapes found on real lines). This covers the library only. See "Not done yet" at the end.

## What the parser returns

`parseIngredientLine(raw)` reads one line and returns this:

| Field             | Meaning                                                                                      |
| ----------------- | -------------------------------------------------------------------------------------------- |
| `originalText`    | The line exactly as it was passed in.                                                        |
| `isSectionHeader` | True for a line such as `For the sauce:`.                                                    |
| `section`         | On a header line, the section name (`sauce`). Otherwise null.                                |
| `quantity`        | The amount, or the low end of a range. Null if there is none.                                |
| `quantityMax`     | The high end of a range such as `2-3`. Null if not a range.                                  |
| `unit`            | A unit key such as `tbsp`, `cup`, or `g`. Null for plain counts like `2 eggs`.               |
| `item`            | The ingredient name. Lowercase. The last word is made singular when a simple rule allows it. |
| `note`            | Size, preparation, and serving words, in reading order.                                      |
| `packageSize`     | A size such as `(14 oz)`, as `{ quantity, unit }`. Null if there is none.                    |
| `needsReview`     | True when a person should check the line.                                                    |
| `reviewReasons`   | The reason codes. See below.                                                                 |

`parseIngredientLine` never throws. A line it cannot read well is flagged. It is not guessed.

`parseIngredientBlock(text)` reads many lines. It does four things:

- It drops blank lines.
- It reads a header line as a section. The lines under it get that `section`.
- It does not return the header lines.
- It adds a zero-based `position`. Headers do not count.

The block parser trims each line first. A header named `Ingredients:` is a title, not a section.

## Conventions

These rules follow the choices recorded on #50. Change them there if they prove wrong.

- **Size and preparation words go in the note.** `1 large onion, diced` gives item `onion` and note `large, diced`.
- **Words that describe the product stay in the item.** Examples: `fresh basil`, `frozen peas`, `ground beef`, `whole milk`.
- **A form word is part of the item when the line has a container or a package size.** Form words are `diced`, `chopped`, `crushed`, `sliced`, `shredded`, `minced`, `peeled`, `mashed`, `grated`, and `pureed`. `1 can diced tomatoes` gives item `diced tomatoes`, so canned and fresh tomatoes stay apart. `2 cups diced tomatoes` has no container, so `diced` is a note and the item is `tomatoes`. The list is `FORM_WORDS` in `words.ts`. A phrase such as `crushed red pepper` is a product name and always stays whole.
- **Brand names go to the note.** The parser cannot find brand names in general. It does not guess. A brand name stays in the item until an alias or a person moves it.
- **A container with a size and no count is one container.** `15 oz can black beans` is quantity 1, unit `can`, package size 15 oz. `(14 oz) can tomatoes` and `400g tin chickpeas` work the same way.
- **A per-item size range keeps its low end as the package size.** The full text goes in the note. `1 (14- to 16-ounce) package tofu` has package size 14 oz and the note `14- to 16-ounce`.
- **A quantity that is only inside parentheses stays in the note, and the line is flagged.** `Butter (1/2 cup)` has no quantity.
- **An alternative with its own amount: the first option is the parse and the rest is the note.** `1 cup butter or 3/4 cup oil` is 1 cup of `butter`, with the note `or 3/4 cup oil`. A choice in parentheses or after a comma goes to the note too: `1 cup milk (or cream)`.
- **A length in place of an amount is one piece.** `1.5 inch ginger` is one `piece` of `ginger`, with the note `1.5 inch`.
- **A line that lists several ingredients behind a label is flagged. It is not split.** `Spices: cumin, paprika, salt` gives item `spices`. One ingredient behind a label is read as that ingredient, and the label goes to the note: `Sauce: 2 tbsp soy sauce`.
- **An amount after the item is a normal amount.** `Butter 1/2 cup`, `Onion 2, chopped`, and `Tomatoes, 3 large` read like `1/2 cup butter`. See "Amount after the item".
- **The parser does not fix typos.** Aliases handle common ones.
- **Double parentheses and stray punctuation in notes are cleaned.** The text stays in the note. `((melted))` and `(, minced)` give the notes `melted` and `minced`.
- **`juice of 1 lemon` is item `lemon`, note `juice`.** `zest and juice of 1 lime` is item `lime`, note `zest and juice`.
- **A vague amount has no quantity and no flag.** `a few sprigs fresh thyme`, `a little olive oil`, and `plenty of basil` keep the words in the note. The parser does not guess a number.
- **A pinch, dash, handful, drizzle, or splash with no number means 1.**
- **Equal range ends become one number.** `2-2` is `2`. Number words work in ranges: `two or three cloves garlic`.
- **`1-1/2`, `1 and 1/2`, and the fraction slash (U+2044) are read as mixed numbers.** Word fractions work too: `one and a half cups`, `a quarter cup`, `two-thirds cup`.
- **Package size** is a size that sits right after the quantity (`1 (14 oz) can`, `2 x 400g cans`, `1 15-ounce can`) or right after a container unit (`1 can (15 oz)`). It is a weight or a volume. A size after a measuring unit is an equal amount, not a package size, so it is dropped: `1 cup (240 ml) milk` has none.
- **A second amount after the unit goes to the note and flags the line.** `1 cup plus 2 tbsp flour` has quantity 1, unit `cup`, note `plus 2 tbsp`.
- **Dimensions go in the note.** `1-inch piece ginger` is one `piece`, with the note `1-inch`.

### Amount after the item

The parser moves the amount to the front, then reads the line as usual. The pattern is strict, so a line that ends in a number for another reason is left alone.

- The item is one to five plain words. A dash or colon may sit between the item and the amount.
- The amount is a number, a range, or `a` before a unit (`a sprig`). A unit, a size word, a note in parentheses, a second amount, or a preparation word may follow. Nothing else may follow.
- A plain count with no unit must be below 100. A plain fraction must be below 1, so `80/20` is not an amount.
- Words such as `serves`, `for`, `of`, `or`, `at`, and `minutes` cannot be in the item. `Serves 4` and `Cheese slices, 2 per sandwich` are not changed.
- The amount may also be the second part of the line, after a comma: `Tomatoes, 3 large`.

### Notes in parentheses

- Nested parentheses become one group. A stray bracket is closed or dropped. `[` and `{` read as `(`.
- A group with no digits goes to the note.
- Between the amount and the unit, a size is the package size. After a measuring unit, a number is an equal amount and is dropped. After the item, everything goes to the note.

### Preparation words at the end

A closed list of preparation words (`PREPARATION_WORDS` in `words.ts`) is moved to the note when it ends the item with no comma. An adverb in front (`finely`) or behind (`chopped finely`) goes with it. `peeled and diced` stays together. At least one word always stays in the item. A closing phrase moves too: `to taste`, `as needed`, `for serving`, `at room temperature`, `cut into cubes`, and `plus extra`.

## Flag reasons

The flag rule is `flagReasons(parsed)`. It reads the original text and the parsed fields only. It does not care which parser made them. `needsReview(parsed)` is true when the list is not empty.

| Reason             | Fires when                                                                                                                                                                                                                                                 |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `no-item`          | No item was found.                                                                                                                                                                                                                                         |
| `digit-in-item`    | A digit is left in the item. The parser missed an amount.                                                                                                                                                                                                  |
| `quantity-missing` | The line starts like an amount (a number or a number word) but no quantity was read. It also fires when the only amount is inside parentheses, as in `Butter (1/2 cup)`. A vague amount such as `a few` does not fire it.                                  |
| `unknown-unit`     | There is a quantity but no unit, and the next word looks like a unit we do not know. This includes short or dotted words, measure words we do not support (`inch`, `cm`), and an item that starts with a plural word followed by more words (`ears corn`). |
| `bad-quantity`     | A range runs backwards, or the amount is zero or less.                                                                                                                                                                                                     |
| `alternative`      | The item still holds a choice: `or`, `and/or`, or a `word/word` slash. A choice that the parser moved to the note does not fire it.                                                                                                                        |
| `multi-item`       | The item contains `and`, or the line lists several ingredients behind a label. `half and half` and a few other names that hold `and` do not fire it.                                                                                                       |
| `compound-amount`  | The line has `plus` or `+` followed by a number, or two amounts in a row such as `1 lb 2 oz`.                                                                                                                                                              |
| `unmatched-item`   | Added by the caller when no canonical ingredient matched. The parser never adds it.                                                                                                                                                                        |

What changed in round 2:

- `alternative` used to read the whole line. It now reads the item. `1 cup milk (or cream)`, `1 cup milk, or cream`, and `1 cup butter or 3/4 cup oil` are no longer flagged, because the first option is the item and the rest is in the note. `butter or oil` inside the item is still flagged. The app shows these lines in the review list and tests that behaviour.
- `quantity-missing` no longer fires on a vague amount.
- `quantity-missing` now fires when the only amount is inside parentheses.
- `multi-item` now fires on a label with a list.
- `digit-in-item` is unchanged. It was right on 18 of 19 real lines.

`alternative`, `multi-item`, and `compound-amount` flag lines that may be read correctly. That is on purpose. A person should choose between `butter or oil`.

The flag rule has no code for leftover words in the item (a stray bracket, a leftover preparation word). A new reason needs a phrase in the app's review list, so it is a follow-up.

## Matching and rows

- `matchCanonical(item, catalog)` finds the canonical ingredient. It tries the name, then an alias, then a plain singular and plural rule on both sides. It never guesses. If two ingredients share a key, the result is no match.
- `buildCatalogIndex(catalog)` and `matchWithIndex(item, index)` do the same for many lines. Build the index once.
- `reviewReasonsWithMatch(parsed, match)` adds `unmatched-item` when an item found no match.
- `toRecipeIngredientRows(parsed, matches)` makes plain objects with the `recipe_ingredients` column names. They have no `id`, no `recipe_id`, and no timestamps. The caller adds `recipe_id`. The package size has no column yet, so it is not stored. An amount the table would reject (zero, or a backwards range) is stored as null, and the row is marked for review.

## How to add a unit

1. Add a fixture first. Put a line that uses the unit in `testdata/ingredients/dev2.json`. Run `pnpm --filter @beryl/core eval --set dev2 --failures dev2` and see it fail.
2. Add one entry to `UNIT_TABLE` in `units.ts`. List every spelling, singular and plural. Set `kind`. Set `container: true` for packages. Set `impliesOne: true` for loose amounts like a pinch.
3. If the word was in `UNSUPPORTED_MEASURE_WORDS`, remove it there.
4. Run the tests. A test checks that no spelling belongs to two units.

## How to add a rule

1. Add a fixture first. Write the line and the right answer in the current tuning set (`dev3.json`). Run `pnpm --filter @beryl/core eval --set dev3 --failures dev3` and see it fail.
2. Change the parser or the flag rule. Keep the change general. Do not write a rule for one line. Put word lists in `words.ts` and units in `units.ts`.
3. Raise `PARSER_VERSION` in `version.ts`. Any change that alters parse output or the flag rule needs a new version. See [Parsing corrections](corrections.md#the-parser-version).
4. Run `pnpm --filter @beryl/core test`. Check that `dev`, `dev2`, and `dev3` do not get worse. If `version.test.ts` fails, copy the new version and hash into it.
5. Update the numbers on this page. The test `doc.test.ts` fails if the page and the script disagree.

Never use `holdout`, `holdout2`, `holdout3`, or `real` to write a rule. The eval script will not print their failures. A test checks that their files do not change.

## Results

Run `pnpm --filter @beryl/core eval` to print these tables.

- `dev`, `dev2`, and `dev3` are design sets. The parser was built on them. Their scores are **optimistic**. `dev3` was written for round 2.
- `holdout`, `holdout2`, and `holdout3` are blind sets, written by hand. Read the warning below before you trust them.
- `real` is a set of lines from real recipe pages. See "Real-line results". It was blind in round 1. **It is not fully blind any more.** See the note there.
- A line is **right** when quantity, unit, and item are all right. This is the same rule as the spike.
- **Wrong** is a line that is not right. **Caught** is wrong and flagged. **Slipped** is wrong and not flagged. **False alarms** are right lines that were flagged.

| Set              | Lines | Quantity |   Unit |   Item | Package |  Note* |   Line | Line 95% CI |
| ---------------- | ----: | -------: | -----: | -----: | ------: | -----: | -----: | ----------: |
| dev              |   228 |   100.0% | 100.0% | 100.0% |  100.0% | 100.0% | 100.0% |        ±0.8 |
| dev2             |   109 |   100.0% | 100.0% | 100.0% |  100.0% | 100.0% | 100.0% |        ±1.7 |
| dev3             |   247 |   100.0% | 100.0% | 100.0% |  100.0% |  98.8% | 100.0% |        ±0.8 |
| holdout (blind)  |    78 |   100.0% | 100.0% |  97.4% |  100.0% |  97.4% |  97.4% |        ±4.1 |
| holdout2 (blind) |    79 |   100.0% | 100.0% | 100.0% |  100.0% | 100.0% | 100.0% |        ±2.3 |
| holdout3 (blind) |   127 |    99.2% |  99.2% |  96.9% |  100.0% |  97.6% |  96.9% |        ±3.3 |
| real (blind)     |   472 |    99.4% |  96.6% |  92.2% |   99.6% |  90.9% |  92.2% |        ±2.4 |

| Set              |   Flagged | Wrong | Caught | Slipped | False alarms | Auto-accepted right |
| ---------------- | --------: | ----: | -----: | ------: | -----------: | ------------------: |
| dev              | 16 (7.0%) |     0 |      0 |       0 |           16 |    100.0% (212/212) |
| dev2             |  8 (7.3%) |     0 |      0 |       0 |            8 |    100.0% (101/101) |
| dev3             |  7 (2.8%) |     0 |      0 |       0 |            7 |    100.0% (240/240) |
| holdout (blind)  |  4 (5.1%) |     2 |      0 |       2 |            4 |       97.3% (72/74) |
| holdout2 (blind) |  4 (5.1%) |     0 |      0 |       0 |            4 |      100.0% (75/75) |
| holdout3 (blind) | 10 (7.9%) |     4 |      3 |       1 |            7 |     99.1% (116/117) |
| real (blind)     | 32 (6.8%) |    37 |      8 |      29 |           24 |     93.4% (411/440) |

Which reasons fired, over all seven sets:

| Reason           | Lines flagged | Parse wrong | Parse right |
| ---------------- | ------------: | ----------: | ----------: |
| alternative      |            32 |           2 |          30 |
| compound-amount  |            19 |           0 |          19 |
| digit-in-item    |             5 |           4 |           1 |
| multi-item       |            22 |           3 |          19 |
| no-item          |             2 |           2 |           0 |
| quantity-missing |             2 |           0 |           2 |

\* Note is informational. Notes are compared as sets of words.

### Before and after round 2

"Before" is the parser at the start of round 2 (after #76). "After" is the parser at the end. The `dev3` and `holdout3` "before" numbers come from running the old parser on those files once, for this table.

| Set              | Lines right, before | Lines right, after | Unflagged lines right, before | Unflagged lines right, after | Flagged, before | Flagged, after |
| ---------------- | ------------------: | -----------------: | ----------------------------: | ---------------------------: | --------------: | -------------: |
| dev              |              100.0% |             100.0% |              100.0% (211/211) |             100.0% (212/212) |       17 (7.5%) |      16 (7.0%) |
| dev2             |               97.2% |             100.0% |                100.0% (96/96) |             100.0% (101/101) |      13 (11.9%) |       8 (7.3%) |
| dev3             |               40.1% |             100.0% |                54.6% (89/163) |             100.0% (240/240) |      84 (34.0%) |       7 (2.8%) |
| holdout (blind)  |               98.7% |              97.4% |                 98.6% (72/73) |                97.3% (72/74) |        5 (6.4%) |       4 (5.1%) |
| holdout2 (blind) |               97.5% |             100.0% |                 98.6% (73/74) |               100.0% (75/75) |        5 (6.3%) |       4 (5.1%) |
| holdout3 (blind) |               63.0% |              96.9% |                 80.9% (72/89) |              99.1% (116/117) |      38 (29.9%) |      10 (7.9%) |
| real             |               87.3% |              92.2% |               91.4% (363/397) |              93.4% (411/440) |      75 (15.9%) |      32 (6.8%) |

`holdout` lost one line, in the `package` shape. The most likely cause is the product-form rule. The rule changed the item of a line with a can and a form word, and the blind file stays as it was. See "Expectations that changed".

### Against the targets

| Target                                | `holdout` (blind) | `holdout2` (blind) | `holdout3` (blind) | `real` | Met on `real`? |
| ------------------------------------- | ----------------- | ------------------ | ------------------ | ------ | -------------- |
| At least 95% of lines right           | 97.4%             | 100.0%             | 96.9%              | 92.2%  | No             |
| At least 98% of unflagged lines right | 97.3% (72/74)     | 100.0% (75/75)     | 99.1% (116/117)    | 93.4%  | No             |
| At most 15% of lines flagged          | 4 (5.1%)          | 4 (5.1%)           | 10 (7.9%)          | 6.8%   | Yes            |
| Quantity at least 99%                 | 100.0%            | 100.0%             | 99.2%              | 99.4%  | Yes            |

Two of the three targets from #77 are not met on `real`. The hand-written blind sets meet most of them. The hand-written sets are easier than real pages. Read them as a floor for regressions, not as a forecast.

Be careful with the blind sets:

- **`holdout` is not fully blind.** The spike page names the failure shapes and five lines that slipped. In round 1, `dev2` was written for those shapes. Treat `holdout` as a partly blind set.
- **`holdout2` was blind in round 1.** In round 2 nobody read its lines or failures. The parser did change, and the author knew the shapes. A score of 100.0% on 79 lines is not proof of anything.
- **`holdout3` is the cleanest hand-written estimate.** It was written after the parser and the flag rule were frozen. It was run once. The parser was not changed after the result.
- **The same person wrote every hand-written set.** The sets are small. The 95% interval is 2 to 4 points on each blind set. A difference of one or two lines means nothing.

For comparison, the spike's hand-rolled parser scored 84.6% on its blind set. It flagged 14.1% of lines, caught 7 of 12 wrong parses, and got 92.5% of unflagged lines right.

### Expectations that changed

One convention changed the expected value of existing hand-written lines. The product-form rule keeps a form word in the item when the line has a container.

| Set  | Line                                      | Before                                   | After                                   |
| ---- | ----------------------------------------- | ---------------------------------------- | --------------------------------------- |
| dev2 | `1 can (14 oz) diced tomatoes, undrained` | item `tomatoes`, note `diced, undrained` | item `diced tomatoes`, note `undrained` |

The same change moved one expected value in `parse.test.ts`. The blind files were not edited. Their scores may move for the same reason.

## Real-line results

The `real` set holds 497 ingredient lines from public recipe pages. 472 lines have a confident label. 25 are marked `uncertain` and are reported apart. The parser was not run on these lines until every label was frozen and committed. The set was **blind** in round 1. Its file has a hash check, and the eval script prints only counts for it.

**`real` is not fully blind any more.** The round 1 counts of wrong lines by shape (17 amounts after the item, 11 notes in parentheses, and so on) told round 2 what to fix. Nobody read a real line, a parse, or a failure in round 2. Even so, the final `real` number is not a clean measure. A fresh capture is needed for that. The capture tool is in `tools/fixture-capture/`.

### How the set was collected

- A GitHub Actions run fetched 56 recipe pages with the tool in `tools/fixture-capture/`. See [fixture-capture.md](fixture-capture.md). It obeyed `robots.txt`, took at most 2 pages per site, and kept only the JSON-LD of each page. 43 pages gave a recipe. 7 had no readable recipe, 5 failed to fetch, and 1 was disallowed by `robots.txt`.
- The tool kept each `recipeIngredient` line as written. We use the cleaned form of the line, because that is what the import path gives the parser.
- The tool dropped the title, the site, the author, the address, and all text but the ingredient lines. Lines were shuffled across pages, so no recipe can be rebuilt. Each line has only a coarse source category and a recipe style.
- 13 lines matched a hand-written line and 1 differed only in case. We dropped them. We also dropped 8 lines that named a recipe site's own brand (for example a flour brand with the site's name), so no site can be guessed from them.
- I labelled every line by hand, in the fixture format and with the conventions on this page. I did not use the parser for labels.
- The JSON-LD lists had no section headers, so this set has no header lines. Header lines are covered only by the hand-written sets.

### Category mix

| Source category               | Lines |
| ----------------------------- | ----: |
| us-blog                       |   181 |
| au-nz                         |    81 |
| large-us-site                 |    83 |
| uk-metric                     |    72 |
| non-english-origin-translated |    52 |
| baking                        |    28 |

The styles are slow-cooker, pie, sauce, sheet-pan, baking, pasta-bake, soup, pasta, dal, rice, bread, curry, casserole, and main.

### Results beside the hand-written sets

The `real` row is in the tables under "Results". These are the headline numbers on the 472 confident lines:

| Measure                        | `real`, before  | `real`, after   | `holdout3` (blind) | Target      |
| ------------------------------ | --------------- | --------------- | ------------------ | ----------- |
| Lines right                    | 87.3% (±3.0)    | 92.2% (±2.4)    | 96.9%              | 95%         |
| Quantity right                 | 96.4%           | 99.4%           | 99.2%              | 99%         |
| Unit right                     | 93.6%           | 96.6%           | 99.2%              | -           |
| Item right                     | 87.3%           | 92.2%           | 96.9%              | -           |
| Lines flagged                  | 75 (15.9%)      | 32 (6.8%)       | 10 (7.9%)          | at most 15% |
| Wrong lines caught by a flag   | 26 of 60        | 8 of 37         | 3 of 4             | -           |
| Wrong lines that slipped       | 34 of 60        | 29 of 37        | 1 of 4             | -           |
| Unflagged lines that are right | 91.4% (363/397) | 93.4% (411/440) | 99.1%              | 98%         |

**Two of the three targets are still not met on real lines.** Lines right went from 87.3% to 92.2%. Flags dropped from 75 to 32 lines, and false alarms dropped from 49 to 24. But the flags now catch 8 of 37 wrong lines, so 29 wrong lines pass unflagged. The flag rule lost most of its catches because the lines it used to catch were the ones round 2 fixed.

By source category, on confident lines (the line column is the share right):

| Group                         | Lines | Line, before | Line, after |   Flagged | Wrong | Caught | Slipped | Auto-accepted right |
| ----------------------------- | ----: | -----------: | ----------: | --------: | ----: | -----: | ------: | ------------------: |
| all                           |   472 |        87.3% |       92.2% | 32 (6.8%) |    37 |      8 |      29 |     93.4% (411/440) |
| au-nz                         |    74 |        83.8% |       89.2% |  6 (8.1%) |     8 |      0 |       8 |       88.2% (60/68) |
| baking                        |    28 |        92.9% |       92.9% | 3 (10.7%) |     2 |      0 |       2 |       92.0% (23/25) |
| large-us-site                 |    80 |        96.3% |       96.3% |  2 (2.5%) |     3 |      0 |       3 |       96.2% (75/78) |
| non-english-origin-translated |    51 |        60.8% |       88.2% |  3 (5.9%) |     6 |      3 |       3 |       93.8% (45/48) |
| uk-metric                     |    68 |        95.6% |       94.1% |  4 (5.9%) |     4 |      0 |       4 |       93.8% (60/64) |
| us-blog                       |   171 |        88.3% |       91.8% | 14 (8.2%) |    14 |      5 |       9 |     94.3% (148/157) |

The `uncertain` lines are not in any number above. 25 lines: 9 right, 16 wrong, 5 flagged. They are mostly brand names in an item (4 lines), product-form words such as `canned` and `no boil`, and lines with no leading quantity.

### The main failure shapes

The script prints these counts without showing any line. A wrong line can have more than one failure.

| Failure shape                                    | Lines, before | Lines, after |
| ------------------------------------------------ | ------------: | -----------: |
| Extra words left in the item                     |            46 |           29 |
| Unit expected, none found                        |            30 |           16 |
| Quantity expected, none found                    |            17 |            3 |
| Preparation word left in the item                |             4 |            3 |
| Other item differences (words lost or different) |             7 |            3 |
| Item missing or invented                         |             1 |            2 |
| Amount left in the item                          |             2 |            0 |

By the shape I gave each line when I labelled it, the wrong lines are:

| Labelled shape                                              | Wrong, before | Wrong, after |
| ----------------------------------------------------------- | ------------: | -----------: |
| Amount after the item name (`Butter ½ cup`)                 |            17 |            3 |
| Note inside parentheses                                     |            11 |           11 |
| No quantity (`to taste`, `for serving`)                     |             6 |            4 |
| Unit word between the amount and the item (`2 ribs celery`) |             5 |            4 |
| Preparation word at the end with no comma                   |             3 |            0 |
| Range                                                       |             3 |            3 |
| Preparation word before the item, or after a comma          |             5 |            3 |
| Package                                                     |             2 |            3 |
| Metric and dual unit                                        |             3 |            3 |
| Other (alternative, count, size, word number)               |             5 |            3 |

What this tells us:

- **The amount-after-item shape is mostly fixed.** 14 of 17 lines are now right. The non-English-origin category went from 60.8% to 88.2%.
- **Trailing preparation words are fixed on this set.** 0 of 3 wrong now.
- **Notes in parentheses did not improve.** 11 lines were wrong before and 11 are wrong now. The rules from round 2 do not reach the cause. We cannot find the cause without reading the lines. That would end the blind status of the set. A fresh capture should come first, then a look at its parenthesis failures.
- **Package lines got worse by one.** The product-form rule is the most likely cause. It is the one convention that changes expected values.
- **One UK line got worse.** 68 lines, 3 wrong before and 4 wrong now. The cause is not known.
- **29 wrong lines pass unflagged.** Most are wrong in the item (extra words) with no digit left in it, so no flag fires. The flag rule needs a leftover-word check. See "Flag reasons".
- **The `digit-in-item` flag still works.** It fired on 5 lines over all sets, and 4 of them were wrong.
- **The `alternative` flag fired on 17 real lines.** That is down from 42. 30 of the 32 lines it flagged over all sets were right.

### Limits

- **The `dev` and `holdout` sets are hand-written and representative. They are not sampled from real pages.** The real mix of shapes will differ. The `real` set shows this.
- English only, US style. No comma decimals.
- A unit that is not in the table is not read. The flag rule catches some of these, not all. A single unknown unit word before an item can slip through if it is not short, not dotted, and not plural.
- Only the last word of an item is made singular. The rule does not know every word.
- The flag rule flags many right lines (`alternative`, `multi-item`, `compound-amount`). They need a person.
- Brand names are not found. They stay in the item.
- A preparation word that is not in the closed list stays in the item: `deseeded`, for example. Add it to `words.ts`.
- `leaf`, `pot`, `bar`, `link`, `square`, and similar words are units only when they come right after the amount. `2 bay leaves` is still the item `bay leaves`. `1 pot roast` reads `pot` as a unit.
- Package size has no database column yet.

## Decisions for the maintainer

- `juice of 1 lemon` is item `lemon`. Another choice is `lemon juice` with no quantity.
- A vague amount has no quantity and no flag. Another choice is a default such as 3 for `a few`.
- Size per item, as in `1 large (about 200 g) potato`, is stored as `packageSize`. Another choice is to drop it.
- `ripe` and `cooled` are note words. `fresh`, `frozen`, and `dried` stay in the item.
- Inline alternatives (`butter or oil` inside the item) stay in the item and stay flagged. Hypothesis 7 on #50 splits them: the first option is the item, the rest is the note, and no flag. The app's review test `reasonsForLine('2 tbsp butter or oil')` expects the flag, and round 2 may not change `apps/web`. If you want the split, change that test in the same pull request as the parser.
- New flag reasons need a phrase in `apps/web/lib/recipes/review.ts`. The list there is closed, so round 2 added none. Reasons that would help: a leftover word in the item, and an amount only inside parentheses (now reported as `quantity-missing`).

## Not done yet

Recipe import. The screens for flagged lines and new ingredients are described in [needs-attention.md](needs-attention.md).
