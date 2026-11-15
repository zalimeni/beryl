# Ingredient parsing

This page explains how Beryl turns ingredient text into data. The code is in `packages/core/src/ingredients/`. The idea came from the spike in [spikes/ingredient-parser.md](spikes/ingredient-parser.md).

Issues: #12 (the parser), #50 (real-line measurement), #77 (round 2, the fixes for the failure shapes found on real lines), and #83 (round 3, a second capture, leftover words, and inline alternatives). This covers the library only. See "Not done yet" at the end.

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
- **An alternative: the first option is the item and the rest is the note.** `1 cup butter or 3/4 cup oil` is 1 cup of `butter`, with the note `or 3/4 cup oil`. `2 tbsp butter or olive oil` is `butter`, with the note `or olive oil`. A choice in parentheses or after a comma goes to the note too: `1 cup milk (or cream)`. The line is not flagged when the first option reads cleanly. See "Inline alternatives".
- **A length in place of an amount is one piece.** `1.5 inch ginger` is one `piece` of `ginger`, with the note `1.5 inch`.
- **A line that lists several ingredients behind a label is flagged. It is not split.** `Spices: cumin, paprika, salt` gives item `spices`. One ingredient behind a label is read as that ingredient, and the label goes to the note: `Sauce: 2 tbsp soy sauce`.
- **An amount after the item is a normal amount.** `Butter 1/2 cup`, `Onion 2, chopped`, and `Tomatoes, 3 large` read like `1/2 cup butter`. See "Amount after the item".
- **The parser does not fix typos.** Aliases handle common ones.
- **Double parentheses and stray punctuation in notes are cleaned.** The text stays in the note. `((melted))` and `(, minced)` give the notes `melted` and `minced`.
- **`juice of 1 lemon` is item `lemon`, note `juice`.** `zest and juice of 1 lime` is item `lime`, note `zest and juice`.
- **A vague amount has no quantity and no flag.** `a few sprigs fresh thyme`, `a little olive oil`, and `plenty of basil` keep the words in the note. The parser does not guess a number.
- **A pinch, dash, handful, drizzle, or splash with no number means 1.**
- **A unit word after the item is the unit.** `3 garlic cloves` is 3 `clove` of `garlic`, the same as `3 cloves garlic`. `4 celery stalks`, `2 thyme sprigs`, and `3 celery ribs` work the same way. The word is moved only when the line has a number and no unit. `2 pork ribs` and `1 cheese stick` stay as they are, because the word before it is part of the product. `whole` or `ground` before `cloves` keeps `cloves` in the item (`1 tsp ground cloves`).
- **A spice name that is also a unit word stays the item when there is no other item.** `Cloves 3-4` is 3 to 4 of `clove`.
- **A size word with a unit and no number is one unit.** `large pinch salt` is 1 `pinch` of `salt`.
- **`deseeded`, `warm`, `good-quality`, and `high-quality` are note words.** `hot` is a note word too (`1 cup hot water`), unless the next word makes it a product name (`hot sauce`, `hot dog`, `hot paprika`, `hot chilli`).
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

### Inline alternatives

The parser splits the item at the first `or`. The first option is the item. The rest, with the `or`, goes to the note. `butter or oil` gives item `butter` and note `or oil`.

- When the first option is one modifier, such as a colour or `fresh`, the modifier is shared. `red or yellow potatoes` gives item `red potatoes` and note `or yellow potatoes`. `fresh or frozen peas` gives item `fresh peas`. The list is `SHARED_HEAD_MODIFIERS` in `words.ts`.
- `or` inside a number or unit part is not split. `1 cup or (240 ml) milk` is `1 cup milk`.
- The line is not flagged when the first option reads cleanly. The code in `alternatives.ts` does the split. See `alternative` and `leftover-words` in "Flag reasons".
- A comma list of alternatives is not split. It is flagged.

### Preparation words at the end

A closed list of preparation words (`PREPARATION_WORDS` in `words.ts`) is moved to the note when it ends the item with no comma. An adverb in front (`finely`) or behind (`chopped finely`) goes with it. `peeled and diced` stays together. At least one word always stays in the item. A closing phrase moves too: `to taste`, `as needed`, `for serving`, `at room temperature`, `cut into cubes`, and `plus extra`.

## Flag reasons

The flag rule is `flagReasons(parsed)`. It reads the original text and the parsed fields only. It does not care which parser made them. `needsReview(parsed)` is true when the list is not empty.

| Reason             | Fires when                                                                                                                                                                                                                                                                |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `no-item`          | No item was found.                                                                                                                                                                                                                                                        |
| `digit-in-item`    | A digit is left in the item. The parser missed an amount.                                                                                                                                                                                                                 |
| `quantity-missing` | The line starts like an amount (a number or a number word) but no quantity was read. It also fires when the only amount is inside parentheses, as in `Butter (1/2 cup)`. A vague amount such as `a few` does not fire it.                                                 |
| `unknown-unit`     | There is a quantity but no unit, and the next word looks like a unit we do not know. This includes short or dotted words, measure words we do not support (`inch`, `cm`), and an item that starts with a plural word followed by more words (`ears corn`).                |
| `bad-quantity`     | A range runs backwards, or the amount is zero or less.                                                                                                                                                                                                                    |
| `alternative`      | The item still holds a choice: `and/or`, or a `word/word` slash. It also fires when a one-word item has a two-word second option, because the first word may share the noun (`1 tbsp honey or maple syrup`). A choice that the parser moved to the note does not fire it. |
| `multi-item`       | The item contains `and`, or the line lists several ingredients behind a label. `half and half` and a few other names that hold `and` do not fire it.                                                                                                                      |
| `compound-amount`  | The line has `plus` or `+` followed by a number, or two amounts in a row such as `1 lb 2 oz`.                                                                                                                                                                             |
| `leftover-words`   | The item holds a word that belongs in the note or nowhere: a stray symbol, a preparation word (`wilted`), an adverb, a function word (`to`, `for`, `with`, `until`), `of` outside a product name, or an `-ed` word that is not a product word. See "Leftover words".      |
| `unmatched-item`   | Added by the caller when no canonical ingredient matched. The parser never adds it.                                                                                                                                                                                       |

What changed in round 2:

- `alternative` used to read the whole line. It now reads the item. `1 cup milk (or cream)`, `1 cup milk, or cream`, and `1 cup butter or 3/4 cup oil` are no longer flagged, because the first option is the item and the rest is in the note. `butter or oil` inside the item is still flagged. The app shows these lines in the review list and tests that behaviour.
- `quantity-missing` no longer fires on a vague amount.
- `quantity-missing` now fires when the only amount is inside parentheses.
- `multi-item` now fires on a label with a list.
- `digit-in-item` is unchanged. It was right on 18 of 19 real lines.

What changed in round 3:

- `alternative` no longer fires on `butter or oil`. The first option is the item now, so the line reads cleanly. It still fires on `and/or`, on a slash, and when a one-word item has a two-word second option. `honey or maple syrup` is an example. The parser cannot tell if `maple` goes with `honey`, so a person checks it.
- `leftover-words` is new. It has a phrase in `apps/web/lib/recipes/review.ts` (`Extra words may be left in the name`) and a test there.

`multi-item` and `compound-amount` flag lines that may be read correctly. That is on purpose. A person should check `salt and pepper`.

### Leftover words

`leftoverWords(item)` in `flag.ts` looks at the final item. The rule fires when the item holds any of these:

- A stray symbol, such as `*` or a bracket.
- A preparation word that is not also a form word (`wilted`, `softened`). Form words such as `diced` can be part of a product name.
- An adverb such as `finely`. `freshly` is allowed.
- A function word: `to`, `for`, `with`, `into`, `until`, `if`, `about`, `plus`, `per`, `than`, `such`, `as`, `then`, `twice`, `once`, `overnight`.
- `of`, unless it is in a product name (`cream of tartar`, `hearts of palm`, `leg of lamb`).
- A word that ends in `-ed` and is not a form word, a preparation word, or a known product word (`canned`, `smoked`, `rolled`, `granulated`, `unsalted`).

Over all nine sets it flagged 15 lines. 11 of them were wrong lines and 4 were right lines (false alarms). On `real2-tune`, which was used to write it, it flagged the lines that had words left over. A known false alarm is `diced tomatoes with green chiles`, where `with` is part of the name.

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

1. Add a fixture first. Write the line and the right answer in a tuning set. The tuning sets are `dev3.json` and `real2-tune.json`. Run `pnpm --filter @beryl/core eval --set dev3 --failures dev3` and see it fail.
2. Change the parser or the flag rule. Keep the change general. Do not write a rule for one line. Put word lists in `words.ts` and units in `units.ts`.
3. Raise `PARSER_VERSION` in `version.ts`. Any change that alters parse output or the flag rule needs a new version. See [Parsing corrections](corrections.md#the-parser-version).
4. Run `pnpm --filter @beryl/core test`. Check that `dev`, `dev2`, `dev3`, and `real2-tune` do not get worse. Their floors are in `accuracy.test.ts`. If `version.test.ts` fails, copy the new version and hash into it.
5. Update the numbers on this page. The test `doc.test.ts` fails if the page and the script disagree.

Never use `holdout`, `holdout2`, `holdout3`, `real`, `real2-blind`, or `corrections-blind` to write a rule. The eval script will not print their failures. A test checks that their files do not change.

## Results

Run `pnpm --filter @beryl/core eval` to print these tables.

- `dev`, `dev2`, and `dev3` are design sets. The parser was built on them. Their scores are **optimistic**. `dev3` was written for round 2 and got 43 new lines in round 3.
- `holdout`, `holdout2`, and `holdout3` are blind sets, written by hand. Read "Which numbers are clean" before you trust them.
- `real` is a set of lines from real recipe pages. See "Real-line results". It was blind in round 1. **It is partly spent now.**
- `real2-tune` and `real2-blind` are the two halves of a second capture of real lines. See "The second capture". `real2-tune` was used to tune the parser, so its scores are **optimistic**. `real2-blind` was never read. It is the clean measure of round 3.
- `corrections-tune` and `corrections-blind` hold lines that people corrected in the app. The export workflow writes them; never edit them by hand. A hash of each line puts 80 percent in `corrections-tune` and 20 percent in `corrections-blind` (`shareOf` in `eval/split.ts`). `corrections-blind` is blind and hash-checked; its hash is in `generated-blind-hashes.json`, which the export rewrites. They are **not in the tables below**, so an export never changes this page. They have no regression floor until `corrections-tune` has 200 confident lines. Run them with `--set corrections-tune,corrections-blind`. See [corrections-export.md](corrections-export.md).
- Some lines from app corrections list the fields they assert in `assert`. The eval scores only those fields. For such a line, **right** means every asserted field among quantity, unit, and item is right.
- A line is **right** when quantity, unit, and item are all right. This is the same rule as the spike.
- **Wrong** is a line that is not right. **Caught** is wrong and flagged. **Slipped** is wrong and not flagged. **False alarms** are right lines that were flagged.

| Set                 | Lines | Quantity |   Unit |   Item | Package |  Note* |   Line | Line 95% CI |
| ------------------- | ----: | -------: | -----: | -----: | ------: | -----: | -----: | ----------: |
| dev                 |   228 |   100.0% | 100.0% | 100.0% |  100.0% | 100.0% | 100.0% |        ±0.8 |
| dev2                |   109 |   100.0% | 100.0% | 100.0% |  100.0% | 100.0% | 100.0% |        ±1.7 |
| dev3                |   290 |   100.0% | 100.0% | 100.0% |  100.0% |  99.0% | 100.0% |        ±0.7 |
| holdout (blind)     |    78 |   100.0% | 100.0% |  96.2% |  100.0% |  96.2% |  96.2% |        ±4.7 |
| holdout2 (blind)    |    79 |   100.0% | 100.0% |  96.2% |  100.0% |  96.2% |  96.2% |        ±4.6 |
| holdout3 (blind)    |   127 |    99.2% |  98.4% |  94.5% |  100.0% |  96.1% |  94.5% |        ±4.1 |
| real (blind)        |   472 |    99.4% |  99.2% |  91.5% |   99.6% |  87.7% |  91.5% |        ±2.5 |
| real2-tune          |   249 |    99.6% |  99.6% |  99.2% |  100.0% |  96.0% |  99.2% |        ±1.3 |
| real2-blind (blind) |   230 |   100.0% |  98.7% |  94.8% |   99.1% |  93.9% |  94.8% |        ±2.9 |

| Set                 |   Flagged | Wrong | Caught | Slipped | False alarms | Auto-accepted right |
| ------------------- | --------: | ----: | -----: | ------: | -----------: | ------------------: |
| dev                 | 10 (4.4%) |     0 |      0 |       0 |           10 |    100.0% (218/218) |
| dev2                |  8 (7.3%) |     0 |      0 |       0 |            8 |    100.0% (101/101) |
| dev3                |  8 (2.8%) |     0 |      0 |       0 |            8 |    100.0% (282/282) |
| holdout (blind)     |  3 (3.8%) |     3 |      0 |       3 |            3 |       96.0% (72/75) |
| holdout2 (blind)    |  3 (3.8%) |     3 |      1 |       2 |            2 |       97.4% (74/76) |
| holdout3 (blind)    |  6 (4.7%) |     7 |      2 |       5 |            4 |     95.9% (116/121) |
| real (blind)        | 24 (5.1%) |    40 |     11 |      29 |           13 |     93.5% (419/448) |
| real2-tune          | 10 (4.0%) |     2 |      2 |       0 |            8 |    100.0% (239/239) |
| real2-blind (blind) | 13 (5.7%) |    12 |      8 |       4 |            5 |     98.2% (213/217) |

Which reasons fired, over all nine sets:

| Reason           | Lines flagged | Parse wrong | Parse right |
| ---------------- | ------------: | ----------: | ----------: |
| alternative      |            13 |           5 |           8 |
| compound-amount  |            23 |           1 |          22 |
| digit-in-item    |             8 |           7 |           1 |
| leftover-words   |            15 |          11 |           4 |
| multi-item       |            27 |           3 |          24 |
| no-item          |             2 |           2 |           0 |
| quantity-missing |             3 |           0 |           3 |
| unknown-unit     |             1 |           1 |           0 |

\* Note is informational. Notes are compared as sets of words.

### The second capture

Round 3 started with a second capture of real recipe lines. The tool and the rules were the same as in round 1. See [fixture-capture.md](fixture-capture.md).

- The run tried 66 pages. 45 gave a recipe. 11 had no recipe data, 9 could not be fetched, and 1 was blocked by `robots.txt`.
- The 45 pages came from these categories: us-blog 15, non-english-origin-translated 8, uk-metric 7, baking 7, large-us-site 4, au-nz 2, and canada 2.
- The run gave 552 lines. We dropped 40 of them: 35 matched a line we already had (25 exactly, 10 except for case), 3 were repeats inside the new batch, 2 named a recipe site's own brand, and 0 were address lines. 512 lines are left.
- I labelled all 512 lines by hand before the parser ran on any of them. The labels were committed first. The labelling rules are the ones on this page.
- One new line was run through the parser by accident before the labels were committed. Its label had been decided before and did not change.
- 33 lines are `uncertain` (19 in `real2-tune`, 14 in `real2-blind`). They are reported apart and are in no accuracy number.
- Equipment lines and instruction lines are `uncertain`. So is a comma list of alternatives.

**The split rule.** Each line goes to one half by its text. The code takes the SHA-256 of the cleaned, lowercase text. If the first byte is even, the line goes to `real2-tune`. If it is odd, the line goes to `real2-blind`. The rule is in `eval/split.ts`. A test checks that both files follow it, and that every category is in both halves. Nobody chose which line went where.

| Source category               | Tune, confident | Tune, uncertain | Blind, confident | Blind, uncertain |
| ----------------------------- | --------------: | --------------: | ---------------: | ---------------: |
| au-nz                         |               9 |               2 |                5 |                1 |
| baking                        |              29 |               0 |               24 |                0 |
| canada                        |              12 |               3 |               18 |                1 |
| large-us-site                 |              14 |               2 |               16 |                0 |
| non-english-origin-translated |              63 |               1 |               49 |                2 |
| uk-metric                     |              30 |               5 |               40 |                3 |
| us-blog                       |              92 |               6 |               78 |                7 |
| All                           |             249 |              19 |              230 |               14 |

`real2-blind` is hash-checked, like the other blind sets. Its failures are never printed. `--unblind` is not allowed on it. The script prints counts only.

The 45 page structures from this capture are also in the repo. See "Page structure tests".

### Before and after round 3

"Before" is the parser at the start of round 3. "After" is the parser at the end. The "before" numbers come from running the old parser once on the current fixture files, for this table. So the `dev` and `dev3` "before" numbers are low for two reasons. Eight expectations changed (see "Expectations that changed"). And `dev3` has 43 new lines.

Blind sets are marked. Do not compare the blind rows as if they were all clean. See "Which numbers are clean".

| Set                 | Lines right, before | Lines right, after | Unflagged lines right, before | Unflagged lines right, after | Flagged, before | Flagged, after |
| ------------------- | ------------------: | -----------------: | ----------------------------: | ---------------------------: | --------------: | -------------: |
| dev                 |               96.9% |             100.0% |              100.0% (212/212) |             100.0% (218/218) |       16 (7.0%) |      10 (4.4%) |
| dev2                |              100.0% |             100.0% |              100.0% (101/101) |             100.0% (101/101) |        8 (7.3%) |       8 (7.3%) |
| dev3                |               87.9% |             100.0% |               94.0% (249/265) |             100.0% (282/282) |       25 (8.6%) |       8 (2.8%) |
| holdout (blind)     |               97.4% |              96.2% |                 97.3% (72/74) |                96.0% (72/75) |        4 (5.1%) |       3 (3.8%) |
| holdout2 (blind)    |              100.0% |              96.2% |                100.0% (75/75) |                97.4% (74/76) |        4 (5.1%) |       3 (3.8%) |
| holdout3 (blind)    |               96.9% |              94.5% |               99.1% (116/117) |              95.9% (116/121) |       10 (7.9%) |       6 (4.7%) |
| real (blind)        |               92.2% |              91.5% |               93.4% (411/440) |              93.5% (419/448) |       32 (6.8%) |      24 (5.1%) |
| real2-tune          |               92.0% |              99.2% |               96.5% (223/231) |             100.0% (239/239) |       18 (7.2%) |      10 (4.0%) |
| real2-blind (blind) |               89.6% |              94.8% |               93.5% (203/217) |              98.2% (213/217) |       13 (5.7%) |      13 (5.7%) |

By source category on `real2-blind` (counts only). `real2-blind` has no line here that I have read.

| Group                         | Lines | Line, before | Line, after |
| ----------------------------- | ----: | -----------: | ----------: |
| all                           |   230 |        89.6% |       94.8% |
| au-nz                         |     5 |        60.0% |       80.0% |
| baking                        |    24 |        91.7% |       95.8% |
| canada                        |    18 |        88.9% |       94.4% |
| large-us-site                 |    16 |        81.3% |       93.8% |
| non-english-origin-translated |    49 |        95.9% |       95.9% |
| uk-metric                     |    40 |        90.0% |       97.5% |
| us-blog                       |    78 |        88.5% |       93.6% |

`au-nz` has 5 lines, so one line is 20 points. Read that row with care.

The failures that remain on `real2-blind` after round 3, by class:

| Class                           | Lines, before | Lines, after |
| ------------------------------- | ------------: | -----------: |
| item: extra words left in item  |            22 |            8 |
| item: words lost from item      |             1 |            3 |
| unit: expected a unit, got none |             8 |            3 |
| item: size word left in item    |             1 |            1 |

By labelled shape, the 12 wrong lines are: alternative 3, no-qty 2, package 2, comma-in-item 1, compound 1, paren-note 1, prep-leading 1, and unit-in-item 1. Before round 3 the 24 wrong lines were: alternative 8, unit-in-item 6, prep-leading 3, no-qty 2, package 2, comma-in-item 1, compound 1, and paren-note 1.

The 14 `uncertain` lines on `real2-blind` are 64.3% right (9 of 14). 9 of them are flagged.

### Against the targets

The targets are from #83. The only clean measure is `real2-blind`.

| Target                                | `real2-blind`   | Met? |
| ------------------------------------- | --------------- | ---- |
| At least 95% of lines right           | 94.8%           | No   |
| At least 98% of unflagged lines right | 98.2% (213/217) | Yes  |
| At most 15% of lines flagged          | 13 (5.7%)       | Yes  |

Two of the three targets are met. Lines right is 0.2 points short. That is one line. The 95% interval is ±2.9 points, so the result is not clearly below or above the target. This work therefore **refers to #83 and does not close it**.

Other numbers on `real2-blind`: quantity 100.0%, unit 98.7%, item 94.8%. The flags caught 8 of 12 wrong lines. 4 wrong lines slipped through without a flag.

### Which numbers are clean

- **`real2-blind` is clean.** Its lines were labelled once and then split by a hash. They were never used to tune anything. I did not read its lines, its parses, or its failures at any step of round 3. I ran the full eval on it once, after the parser was frozen. I made no change after that run.
- **One caveat on `real2-blind`.** I labelled both halves. So I knew the lines of both halves when I wrote the labels. I wrote the rules from `real2-tune` failures and from general word lists. I did not add a rule for a word that I remembered from a blind line.
- **`real` is partly spent.** Round 2 used the counts of wrong lines by shape. Its labels also use the old convention for alternatives (the whole phrase stays in the item). Round 3 uses the new convention (the first option is the item). So its alternative lines now look wrong. The `alternative` shape went from 17 of 18 right to 2 of 18. Read the `real` row as a regression check only.
- **`holdout`, `holdout2`, and `holdout3` are not clean now.** Their labels use the old alternative convention too. They also cannot be edited, because their hashes are checked. They each lost one to three lines. The shape counts show that most of the loss is in `alternative` (`holdout2` 2 of 2 to 0 of 2, `holdout3` 5 of 5 to 2 of 5). `holdout2` also lost one line in the `int` shape, and `holdout3` lost one in the `range` shape. I cannot look at those lines, so I do not know why. See "Decisions for the maintainer".
- **`real2-tune` is optimistic.** The parser was tuned on it.

For comparison, the spike's hand-rolled parser scored 84.6% on its blind set. It flagged 14.1% of lines, caught 7 of 12 wrong parses, and got 92.5% of unflagged lines right.

### What the parenthesis work found

The brief for round 3 asked for a fix for notes in parentheses. This was the biggest failure shape on `real` (11 of 60 lines wrong).

- On `real2-tune`, all 83 lines with a note in parentheses were already right before round 3.
- 11 of the 20 wrong lines on `real2-tune` held parentheses. Each failed for another reason: an alternative, a unit after the item, `or (200 grams)`, or a label.
- 29 test lines that I wrote to match the failure shape were all right.
- So the code did not change in a general way. Two small clean-ups went in. A bracket is removed from a note after a comma, and a trailing `*` is removed.
- On `real`, the paren-note shape went from 49 of 60 to 56 of 60 right. The cause is probably the same fixes as above (alternatives, `or (240 ml)`, and units after the item). I did not read those lines to confirm it.

I could not find a failure shape for parenthesised notes without reading `real`, which would end its blind status. This is an open question. See "Decisions for the maintainer".

### Expectations that changed

Round 3 changed the expected value of eight hand-written lines. The convention for inline alternatives changed: the first option is the item, and the rest goes to the note.

| Set  | Line                                 | Before                                   | After                                           |
| ---- | ------------------------------------ | ---------------------------------------- | ----------------------------------------------- |
| dev  | `2 tbsp butter or olive oil`         | item `butter or olive oil`               | item `butter`, note `or olive oil`              |
| dev  | `1 cup milk or cream`                | item `milk or cream`                     | item `milk`, note `or cream`                    |
| dev  | `1/2 cup sour cream or plain yogurt` | item `sour cream or plain yogurt`        | item `sour cream`, note `or plain yogurt`       |
| dev  | `1 tsp dried oregano or thyme`       | item `dried oregano or thyme`            | item `dried oregano`, note `or thyme`           |
| dev  | `2 tbsp lime juice or lemon juice`   | item `lime juice or lemon juice`         | item `lime juice`, note `or lemon juice`        |
| dev  | `1 cup white or brown rice`          | item `white or brown rice`               | item `white rice`, note `or brown rice`         |
| dev  | `butter or oil, for the pan`         | item `butter or oil`, note `for the pan` | item `butter`, note `or oil, for the pan`       |
| dev3 | `1 cup chicken or vegetable broth`   | item `chicken or vegetable broth`        | item `chicken broth`, note `or vegetable broth` |

The web app has a test file that held `2 tbsp butter or oil` as its example of a flagged line. `review.test.ts` changed. `2 tbsp butter or oil` now gives no reason (or only `unmatched-item`). `1 tbsp honey or maple syrup` is the new example that still gives `alternative`. Three other web test files also use `butter or oil`. They are outside the files this work may touch. They need the same swap. See "Decisions for the maintainer".

### Round 2 results, for history

These are the round 2 numbers. They were true at the end of round 2. The tables above are the current ones.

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

### Against the targets in round 2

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

### Expectations that changed in round 2

One convention changed the expected value of existing hand-written lines. The product-form rule keeps a form word in the item when the line has a container.

| Set  | Line                                      | Before                                   | After                                   |
| ---- | ----------------------------------------- | ---------------------------------------- | --------------------------------------- |
| dev2 | `1 can (14 oz) diced tomatoes, undrained` | item `tomatoes`, note `diced, undrained` | item `diced tomatoes`, note `undrained` |

The same change moved one expected value in `parse.test.ts`. The blind files were not edited. Their scores may move for the same reason.

## Real-line results

This section is about the first capture (`real`). Its numbers are from the end of round 2. The current numbers for `real` are in the tables under "Results". The second capture is under "The second capture".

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
- A preparation word that is not in the closed list stays in the item. The `leftover-words` flag catches many of these. Add the word to `words.ts`.
- Brand names inside an item are not found, so a line such as `1 can Brand-name tomatoes` keeps the brand. `toasted` is moved to the note, but some labels keep it in a product name (`toasted sesame oil`).
- A choice that shares a noun in a way the parser cannot see (`Campari or Aperol liqueur`) is flagged, not split.
- `leaf`, `pot`, `bar`, `link`, `square`, and similar words are units only when they come right after the amount. `2 bay leaves` is still the item `bay leaves`. `1 pot roast` reads `pot` as a unit.
- Package size has no database column yet.

## Decisions for the maintainer

- `juice of 1 lemon` is item `lemon`. Another choice is `lemon juice` with no quantity.
- A vague amount has no quantity and no flag. Another choice is a default such as 3 for `a few`.
- Size per item, as in `1 large (about 200 g) potato`, is stored as `packageSize`. Another choice is to drop it.
- `ripe` and `cooled` are note words. `fresh`, `frozen`, and `dried` stay in the item.
- Inline alternatives are split now. The first option is the item and the rest is the note. The cost is that the second option has no ingredient of its own. The app shows only the first. Another choice is to keep the second option as a second row.
- The old blind files (`holdout`, `holdout2`, `holdout3`) and `real` use the whole-phrase convention for alternatives. Their scores fell for that reason. Their files cannot be edited. A fresh hand-written blind set would replace them.
- One line in `holdout2` (shape `int`) and one in `holdout3` (shape `range`) got worse. I cannot look at them. A person who may read `holdout2` and `holdout3` could find the cause.
- Parenthesised notes: I found no failure on `real2-tune`. The 4 lines still wrong on `real` need a person to read them.
- New flag reasons need a phrase in `apps/web/lib/recipes/review.ts`. The list there is closed. Round 3 added `leftover-words` and its phrase.
- Four web tests use `butter or oil` as a flagged example, in `line-view.test.ts`, `context.test.ts`, and `build-rows.test.ts` (two tests). They fail now. Swap the line for `honey or maple syrup`. These files are outside the files round 3 may touch.
- `docs/recipes.md` may still describe the old alternative convention. It was not changed.

## Not done yet

Recipe import. The screens for flagged lines and new ingredients are described in [needs-attention.md](needs-attention.md).
