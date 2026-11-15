# Ingredient parsing

This page explains how Beryl turns ingredient text into data. The code is in `packages/core/src/ingredients/`. The idea came from the spike in [spikes/ingredient-parser.md](spikes/ingredient-parser.md).

Issue: #12. This covers the library only. See "Not done yet" at the end.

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

- **Size and preparation words go in the note.** `1 large onion, diced` gives item `onion` and note `large, diced`.
- **Words that describe the product stay in the item.** Examples: `fresh basil`, `frozen peas`, `ground beef`, `crushed tomatoes`.
- **`diced tomatoes` is `tomato` with the note `diced`.** This is a choice. See "Decisions for the maintainer".
- **`juice of 1 lemon` is item `lemon`, note `juice`.** `zest and juice of 1 lime` is item `lime`, note `zest and juice`.
- **`a few sprigs fresh thyme` has no quantity.** The note says `a few`. The line is flagged. We do not guess a number.
- **A pinch, dash, handful, or splash with no number means 1.**
- **Equal range ends become one number.** `2-2` is `2`.
- **`1-1/2`, `1 and 1/2`, and the fraction slash (U+2044) are read as mixed numbers.**
- **Package size** is a size that sits right after the quantity (`1 (14 oz) can`, `2 x 400g cans`, `1 15-ounce can`) or right after a container unit (`1 can (15 oz)`). It is a weight or a volume. A size after a measuring unit is an equal amount, not a package size, so it is dropped: `1 cup (240 ml) milk` has none.
- **A second amount after the unit goes to the note and flags the line.** `1 cup plus 2 tbsp flour` has quantity 1, unit `cup`, note `plus 2 tbsp`.
- **Dimensions go in the note.** `1-inch piece ginger` is one `piece`, with the note `1-inch`.

## Flag reasons

The flag rule is `flagReasons(parsed)`. It reads the original text and the parsed fields only. It does not care which parser made them. `needsReview(parsed)` is true when the list is not empty.

| Reason             | Fires when                                                                                                                                                                                                                                                 |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `no-item`          | No item was found.                                                                                                                                                                                                                                         |
| `digit-in-item`    | A digit is left in the item. The parser missed an amount.                                                                                                                                                                                                  |
| `quantity-missing` | The line starts like an amount (a number, a number word, `a few`) but no quantity was read.                                                                                                                                                                |
| `unknown-unit`     | There is a quantity but no unit, and the next word looks like a unit we do not know. This includes short or dotted words, measure words we do not support (`inch`, `cm`), and an item that starts with a plural word followed by more words (`ears corn`). |
| `bad-quantity`     | A range runs backwards, or the amount is zero or less.                                                                                                                                                                                                     |
| `alternative`      | The line has `or`, `and/or`, or a `word/word` slash.                                                                                                                                                                                                       |
| `multi-item`       | The item contains `and`.                                                                                                                                                                                                                                   |
| `compound-amount`  | The line has `plus` or `+` followed by a number, or two amounts in a row such as `1 lb 2 oz`.                                                                                                                                                              |
| `unmatched-item`   | Added by the caller when no canonical ingredient matched. The parser never adds it.                                                                                                                                                                        |

`alternative`, `multi-item`, and `compound-amount` flag lines that may be read correctly. That is on purpose. A person should choose between `butter or oil`.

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

1. Add a fixture first. Write the line and the right answer in `dev2.json`. Run the eval and see it fail.
2. Change the parser or the flag rule. Keep the change general. Do not write a rule for one line.
3. Run `pnpm --filter @beryl/core test`. Check that `dev` and `dev2` do not get worse.
4. Update the numbers on this page. The test `doc.test.ts` fails if the page and the script disagree.

Never use `holdout` or `holdout2` to write a rule. The eval script will not print their failures. A test checks that their files do not change.

## Results

Run `pnpm --filter @beryl/core eval` to print these tables.

- `dev` and `dev2` are design sets. The parser was built on them. Their scores are **optimistic**.
- `holdout` and `holdout2` are blind sets. Read the warning below before you trust them.
- A line is **right** when quantity, unit, and item are all right. This is the same rule as the spike.
- **Wrong** is a line that is not right. **Caught** is wrong and flagged. **Slipped** is wrong and not flagged. **False alarms** are right lines that were flagged.

| Set              | Lines | Quantity |   Unit |   Item | Package |  Note* |   Line | Line 95% CI |
| ---------------- | ----: | -------: | -----: | -----: | ------: | -----: | -----: | ----------: |
| dev              |   228 |   100.0% | 100.0% | 100.0% |  100.0% | 100.0% | 100.0% |        ±0.8 |
| dev2             |   109 |   100.0% |  97.2% |  97.2% |  100.0% | 100.0% |  97.2% |        ±3.4 |
| holdout (blind)  |    78 |   100.0% | 100.0% |  98.7% |  100.0% |  98.7% |  98.7% |        ±3.3 |
| holdout2 (blind) |    79 |   100.0% |  97.5% |  97.5% |  100.0% | 100.0% |  97.5% |        ±4.0 |

| Set              |    Flagged | Wrong | Caught | Slipped | False alarms | Auto-accepted right |
| ---------------- | ---------: | ----: | -----: | ------: | -----------: | ------------------: |
| dev              |  17 (7.5%) |     0 |      0 |       0 |           17 |    100.0% (211/211) |
| dev2             | 13 (11.9%) |     3 |      3 |       0 |           10 |      100.0% (96/96) |
| holdout (blind)  |   5 (6.4%) |     1 |      0 |       1 |            5 |       98.6% (72/73) |
| holdout2 (blind) |   5 (6.3%) |     2 |      1 |       1 |            4 |       98.6% (73/74) |

Which reasons fired, over all four sets:

| Reason           | Lines flagged | Parse wrong | Parse right |
| ---------------- | ------------: | ----------: | ----------: |
| alternative      |            11 |           0 |          11 |
| compound-amount  |            15 |           0 |          15 |
| multi-item       |             7 |           0 |           7 |
| quantity-missing |             3 |           0 |           3 |
| unknown-unit     |             4 |           4 |           0 |

\* Note is informational. Notes are compared as sets of words.

### Against the spike's targets

| Target from the spike                 | `holdout` (blind) | `holdout2` (blind) | Met on these sets? |
| ------------------------------------- | ----------------- | ------------------ | ------------------ |
| At least 95% of lines right           | 98.7%             | 97.5%              | Yes                |
| At least 98% of unflagged lines right | 98.6% (72/73)     | 98.6% (73/74)      | Yes                |
| At most 15% of lines flagged          | 5 (6.4%)          | 5 (6.3%)           | Yes                |
| Quantity at least 99%                 | 100.0%            | 100.0%             | Yes                |

The spike set these targets for **300 or more real recipe lines**. We do not have that sample. So the targets are **not proven**. These numbers only say that the parser does well on lines that one author wrote.

Be careful with the two blind sets:

- **`holdout` is not fully blind.** The spike page names the failure shapes and five lines that slipped. I wrote `dev2` for those shapes, and I added the units and rules that they needed. I did not read the `holdout` lines or failures to do it. I did read the lines that have a parenthesis, to add the `packageSize` field. Treat `holdout` as a partly blind set.
- **`holdout2` is the better estimate.** I wrote it after the parser and the flag rule were frozen. I ran it once. I did not change the parser after I saw the result.
- **The same person wrote every set.** The spike lost 13 points between `dev` and `holdout`. Here the gap is smaller. That may be because I knew what the parser could do when I wrote `holdout2`. Expect real pages to score lower.
- **The sets are small.** The 95% interval is about 3 to 4 points on each blind set. A difference of one or two lines means nothing.

For comparison, the spike's hand-rolled parser scored 84.6% on its blind set. It flagged 14.1% of lines, caught 7 of 12 wrong parses, and got 92.5% of unflagged lines right.

## Limits

- **The fixtures are hand-written and representative. They are not sampled from real pages.** The real mix of shapes will differ. Real lines will have shapes I did not think of.
- English only, US style. No comma decimals. No lines that join several ingredients with `;`.
- A unit that is not in the table is not read. The flag rule catches some of these, not all. A single unknown unit word before an item (`1 pat butter`) can slip through if it is not short, not dotted, and not plural.
- Only the last word of an item is made singular. The rule does not know every word.
- The flag rule flags many right lines (`alternative`, `multi-item`, `compound-amount`). They need a person.
- Trailing preparation words with no comma (`2 cloves garlic minced`) are not moved to the note.
- Package size has no database column yet.

## Decisions for the maintainer

- `diced tomatoes` and `chopped tomatoes` give item `tomato` and a note. Another choice is to keep them as products.
- `juice of 1 lemon` is item `lemon`. Another choice is `lemon juice` with no quantity.
- `a few` gives no quantity and a flag. Another choice is a default such as 3.
- Size per item, as in `1 large (about 200 g) potato`, is stored as `packageSize`. Another choice is to drop it.
- `ripe` and `cooled` are note words. `fresh`, `frozen`, and `dried` stay in the item.

## Not done yet

Recipe import. The screens for flagged lines and new ingredients are described in [needs-attention.md](needs-attention.md).
