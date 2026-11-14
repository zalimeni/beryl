# Spike: ingredient line parser accuracy

Issue: #4. Date: 2026-11-14. Code: `spikes/ingredient-parser/`.

## Question

Beryl stores each ingredient as a line of plain text, such as `1 (14 oz) can chickpeas, drained`. Groceries, stock hints, and nutrition all need that line turned into data: quantity, unit, item, and a note.

This spike asks three things:

1. How far does a plain parser (no AI) get?
2. Which approach should we build on?
3. What rule decides "flag this line for review"?

## Short answer

- A plain parser reads **quantities well** (at least 90.8% on every candidate and set). The hard parts are **units and items**.
- On lines the author did not tune against, the hand-rolled parser got **84.6%** of whole lines right (66 of 78). `ingredient-parser-ts` got 82.1%. The other two libraries got 65.4% or less. With 78 lines, the margin of error is about 8 points, so the top two are tied.
- Recommendation: **build on a small hand-rolled parser** and grow it with fixtures. Do not adopt a library as the core. Details are below.
- The flag rule caught 7 of the 12 wrong parses on the blind lines (58%). Of the lines it let through, 92.5% were right. That is not good enough yet. The accuracy target below says how far to push it.

## Method

### Fixtures

All lines are hand-written by the author. None are copied from websites. They cover whole numbers, fractions, unicode fractions, decimals, ranges, metric and US units, plurals, counts with no unit, size words, package sizes in parentheses, notes after a comma, "to taste" lines, alternatives, section headers, and messy shapes (bullets, extra spaces, upper case).

There are two sets:

| Set | Lines | Purpose |
| --- | ---: | --- |
| `dev` | 228 | Used while building the parser and the flag rule. Treat its scores as **optimistic**. |
| `holdout` | 78 | Written after the parser and the flag rule were frozen. The hand-rolled parser was not changed after the first run on it. Use this as the honest estimate. (The flag rule, the scoring, and the library adapters did change afterward. See Limits.) |

The files are `fixtures/dev.json` and `fixtures/holdout.json`. Each line has the raw text, the expected quantity, unit, item, and note, and a `shape` tag.

Rules for the expected values:

- **Quantity** is a number, or a `[min, max]` range. It is `null` when the line has no amount.
- **Unit** is a canonical name such as `tbsp`, `cup`, `oz`, `g`, `clove`, `can`. Plain counts have no unit. Package sizes like `(14 oz)` are dropped. They are not scored.
- **Item** is the bare ingredient name. Size words (`large`) and preparation words (`chopped`) go in the note, not the item. Words that describe the product stay in the item (`fresh basil`, `frozen peas`, `ground beef`).
- **Note** holds size, preparation, and serving text, in reading order.
- **Header** lines (`For the sauce:`) have no quantity, unit, item, or note.

### Candidates

I searched the npm registry and picked three libraries with different designs. I also wrote one small parser.

| Candidate | Version | License | Last publish | Types | Runtime deps | Unpacked size | Design |
| --- | --- | --- | --- | --- | ---: | ---: | --- |
| `parse-ingredient` | 3.2.0 | MIT | 2026-11-04 | built in | 1 (`numeric-quantity`) | 557 KB + 385 KB | Rules. 30 releases since 2021. |
| `@jclind/ingredient-parser` | 2.3.0 | ISC | 2026-11-01 | built in | 0 | 154 KB | Rules. 70 releases since 2023. Also ships price and enrichment helpers we do not need. |
| `ingredient-parser-ts` | 1.0.0 | MIT | 2026-07-16 | built in | 0 | 5.4 MB | A port of a Python machine-learning tagger (a CRF model). ESM only. Node 20 or newer. One release so far. |
| Hand-rolled | n/a | n/a | n/a | yes | 0 | about 240 lines of source | Tokenizer plus rules (`src/handrolled.ts`, `src/units.ts`). |

Each library lists one npm maintainer. I saw other packages and did not run them: `recipe-ingredient-parser-v3` (last publish 2025-02-18), `@magrinj/parse-ingredients` 1.0.0, and `ingredient-parser-typescript` 0.3.0 (12 MB, same Python lineage as `ingredient-parser-ts`).

Each library returns its own shape. A small adapter in `src/adapters.ts` maps each one to the same shape. The adapters are generous on purpose:

- Unit names are mapped to canonical names with one shared table.
- Item names are compared without case, punctuation, or plural endings.
- `parse-ingredient` appears twice. **As shipped** uses the library defaults and reads `description` as the item. **Adapted** uses its documented options (stop reading `large` as a unit, add eight missing units) and also strips parentheses and splits the note at the first comma.
- For `ingredient-parser-ts`, the adapter rebuilds `salt and pepper` from the text, because the library returns two separate names.

### Scoring

- **Quantity, unit, item:** exact match after the normalization above. Ranges match as `[min, max]`. A single number matches a range of equal ends.
- **Line:** quantity, unit, and item are all right. This is the headline number.
- **Line (no headers):** the same, without the header lines. Two libraries have no header feature.
- **Line (lenient item):** accepts `large onion` for `onion`, and cuts the item at the first comma. This removes the effect of my convention that size and prep words go in the note.
- **Note:** shown for information only. Libraries split notes in different ways.
- A parser that throws counts as a wrong, flagged line. None threw on these fixtures (see the Throws column). `ingredient-parser-ts` does throw on an empty string.

## Results

### Blind set (`holdout`, 78 lines)

This is the number to trust.

| Candidate                           | Quantity |  Unit |  Item |  Line | Line 95% CI | Line (no headers) | Line (lenient item) | Note* | Throws |
| ----------------------------------- | -------: | ----: | ----: | ----: | ----------: | ----------------: | ------------------: | ----: | -----: |
| hand-rolled (this spike)            |    92.3% | 91.0% | 85.9% | 84.6% |        ±8.0 |             84.0% |               87.2% | 93.6% |      0 |
| parse-ingredient 3.2.0 (adapted)    |    92.3% | 87.2% | 69.2% | 65.4% |       ±10.3 |             64.0% |               83.3% | 75.6% |      0 |
| parse-ingredient 3.2.0 (as shipped) |    92.3% | 79.5% | 37.2% | 34.6% |       ±10.3 |             32.0% |               64.1% | 52.6% |      0 |
| @jclind/ingredient-parser 2.3.0     |    93.6% | 82.1% | 65.4% | 62.8% |       ±10.5 |             65.3% |               73.1% | 67.9% |      0 |
| ingredient-parser-ts 1.0.0          |    96.2% | 96.2% | 85.9% | 82.1% |        ±8.4 |             85.3% |               88.5% | 82.1% |      0 |

### Design set (`dev`, 228 lines)

I wrote these lines while building the hand-rolled parser. The hand-rolled score here is inflated.

| Candidate                           | Quantity |  Unit |  Item |  Line | Line 95% CI | Line (no headers) | Line (lenient item) | Note* | Throws |
| ----------------------------------- | -------: | ----: | ----: | ----: | ----------: | ----------------: | ------------------: | ----: | -----: |
| hand-rolled (this spike)            |    98.2% | 99.1% | 97.8% | 97.8% |        ±2.0 |             97.7% |               97.8% | 97.8% |      0 |
| parse-ingredient 3.2.0 (adapted)    |    90.8% | 89.9% | 73.7% | 73.2% |        ±5.7 |             72.4% |               86.0% | 81.1% |      0 |
| parse-ingredient 3.2.0 (as shipped) |    90.8% | 84.6% | 53.5% | 50.4% |        ±6.4 |             48.9% |               73.7% | 67.5% |      0 |
| @jclind/ingredient-parser 2.3.0     |    93.0% | 88.6% | 73.2% | 73.2% |        ±5.7 |             75.6% |               79.8% | 78.5% |      0 |
| ingredient-parser-ts 1.0.0          |    96.5% | 95.6% | 94.7% | 89.9% |        ±3.9 |             92.8% |               89.9% | 90.4% |      0 |

### What the numbers say

- **Quantity is nearly solved.** Every candidate reads at least 90.8% of quantities, and 92.3% or more on the blind set.
- **Item is the weak spot.** Libraries often leave size words and prep words in the item (`chopped onion`, `large onion`). The lenient column shows how much of that is a convention choice. With the lenient rule, `parse-ingredient` (adapted) rises from 65.4% to 83.3% on the blind set.
- **The hand-rolled parser fell from 97.8% to 84.6%** between the design set and the blind set. That 13-point drop is the cost of tuning to your own examples. Expect a similar drop on real recipe pages, or worse.
- **`ingredient-parser-ts` fell less**, from 89.9% to 82.1%. It handles the odd shapes better (see below), but it also makes its own mistakes.
- **Speed:** hand-rolled, `parse-ingredient`, and `@jclind` take about 25 to 35 microseconds a line. `ingredient-parser-ts` takes about 1.8 milliseconds a line, plus about 230 milliseconds on the first call to load its model. These numbers vary by machine. They matter little for parsing at save time.

## Failure shapes

The table counts whole-line accuracy per shape, with both sets combined. Column names are candidate ids: `hand`, `pi` (parse-ingredient, adapted), `pi-raw` (as shipped), `jclind`, `ts`. Read the `hand` column with care. I wrote rules for most of these shapes while looking at the dev lines, so the blind set is the better guide for the `hand` column.

| Shape        |  hand |    pi | pi-raw | jclind |    ts |
| ------------ | ----: | ----: | -----: | -----: | ----: |
| prep         | 25/25 | 24/25 |   0/25 |  23/25 | 23/25 |
| package      | 21/21 | 17/21 |   0/21 |  15/21 | 19/21 |
| int          | 20/20 | 20/20 |  20/20 |  20/20 | 20/20 |
| hard         |  7/19 |  5/19 |   2/19 |   7/19 | 17/19 |
| messy        | 18/18 | 14/18 |   9/18 |  14/18 | 16/18 |
| no-qty       | 17/17 | 15/17 |   5/17 |  13/17 | 16/17 |
| prep-leading | 15/16 |  0/16 |   0/16 |   5/16 | 16/16 |
| range        | 15/15 | 15/15 |  14/15 |  14/15 | 15/15 |
| count        | 14/14 | 14/14 |  14/14 |  12/14 | 13/14 |
| approx       | 13/14 |  0/14 |   0/14 |   8/14 | 11/14 |
| metric       | 13/13 | 11/13 |  10/13 |  11/13 | 13/13 |
| abbrev       | 12/12 | 10/12 |  10/12 |  10/12 | 12/12 |
| plural       | 12/12 | 12/12 |   9/12 |   7/12 | 12/12 |
| dual-unit    | 12/12 | 11/12 |   0/12 |  11/12 | 12/12 |
| size         | 11/11 |  0/11 |   0/11 |   9/11 | 10/11 |
| fraction     | 10/10 | 10/10 |  10/10 |  10/10 | 10/10 |
| header       | 10/10 | 10/10 |  10/10 |   0/10 |  0/10 |
| word-number  | 10/10 |  1/10 |   1/10 |   0/10 |  6/10 |
| unicode      |   8/9 |   9/9 |    9/9 |    8/9 |   9/9 |
| mixed        |   6/8 |   6/8 |    6/8 |    6/8 |   7/8 |
| alternative  |   8/8 |   8/8 |    7/8 |    7/8 |   6/8 |
| decimal      |   6/6 |   6/6 |    6/6 |    6/6 |   6/6 |
| compound     |   6/6 |   0/6 |    0/6 |    0/6 |   0/6 |

The main failure shapes, from most to least damaging:

1. **Size and prep words stuck in the item.** `1 large onion`, `2 cups chopped onion`, `1 cup packed brown sugar`. `parse-ingredient` fails all 11 size lines and all 16 prep-first lines, because it keeps those words in the description. `@jclind` fails 11 of the 16 prep-first lines. Some of this is my convention. A later step can strip these words from the item.
2. **Number words and "a".** `one onion`, `a lemon`, `half an onion`, `a pinch of salt`. `parse-ingredient` gets 1 of 10 and `@jclind` gets 0 of 10. `ingredient-parser-ts` gets 6 of 10 and misses `a lemon`, `an egg`, `half an onion`, and `1 dozen eggs`.
3. **Compound amounts.** `1 cup plus 2 tbsp flour`, `1 lb 2 oz potatoes`. No library gets any of the 6. `ingredient-parser-ts` drops the quantity. The others leave `plus 2 tbsp flour` in the item. The hand-rolled parser passes all 6, but I wrote that rule because I knew the shape was coming.
4. **Section headers.** `For the sauce:`. `@jclind` and `ingredient-parser-ts` have no header idea, so they score 0 of 10. `parse-ingredient` has an `isGroupHeader` flag and gets 10 of 10.
5. **Units the parser does not know.** `parse-ingredient` does not know `jar`, `packet`, `bottle`, `stalk`, `slice`, `handful`, `splash`, or `tin` until you add them. `@jclind` reads `2 bunches kale` as an item (`bunches kale`) with no unit. The hand-rolled parser does not know `rib`, `block`, `knob`, or `cube` (blind set).
6. **Odd number syntax.** `1-1/2 cups` is read as a range by both the hand-rolled parser (`[1, 0.5]`) and `ingredient-parser-ts` (`[0.5, 1]`). `1 and 1/2 cups` and the fraction-slash character in `1⁄2 cup` (U+2044) broke the hand-rolled parser. `1 or 2 jalapenos` broke `@jclind`.
7. **Commas inside the item.** `4 boneless, skinless chicken thighs`. The hand-rolled parser splits at the comma and returns `boneless`.
8. **Recipe-style phrases.** `juice of 1 lemon`, `zest and juice of 1 lime`, `a few sprigs fresh thyme`. The hand-rolled parser and `parse-ingredient` get these wrong. `ingredient-parser-ts` handles most of them. The right answer also needs a decision about what the "item" is (the lemon, not the juice).
9. **Library quirks.** `ingredient-parser-ts` returns `bay leaves` for `1 bay leaf`, copies an adjective into each alternative (`dried oregano or dried thyme`), reads `2 CUPS Milk` with no unit, and names the unit `fluid_ounce` for `fl. oz.` (the adapter maps it). `@jclind` returns `bay leaf` as a unit.

## Recommendation

**Build on a small hand-rolled parser. Do not make a library the core.**

Why:

- **Accuracy does not separate the top two.** On the blind set, the hand-rolled parser (84.6%) and `ingredient-parser-ts` (82.1%) are within the margin of error. Both are far ahead of `parse-ingredient` (65.4% adapted, 34.6% as shipped) and `@jclind` (62.8%).
- **The two rule-based libraries need glue code.** To reach their numbers I added options, adapters, and comma splitting, and `@jclind` still has no header detection. That is a large part of the hand-rolled work, and we still would not control their unit lists or number words.
- **`ingredient-parser-ts` is the strongest library, but it is a poor core.** It is a 5.4 MB model with one release, it is ESM only, it throws on an empty string, and its output is hard to correct. When it gets a line wrong, we cannot fix that line with a rule. We can only work around it. (This is a judgement, not a measured result.)
- **A hand-rolled parser is cheap to improve.** Every wrong line becomes a fixture and a one-line rule. The gaps found in the blind set (`rib`, `knob`, `block`, `freshly squeezed`, `1 and 1/2`, U+2044) each look small to fix. I did not test the fixes.
- **Use `ingredient-parser-ts` as a yardstick, not as a dependency.** It is a useful second opinion in tests. See "Second opinion" below.

This is a recommendation for the *starting point*. If the real-page sample (see the accuracy target) shows the hand-rolled parser stuck below target, then revisit `ingredient-parser-ts` for the lines the rules cannot handle.

## Flagging rule

The rule looks only at the raw line and the parsed result. It does not depend on the parser, so it also works on library output. A line is marked **needs review** when at least one of these is true:

| Reason | Fires when |
| --- | --- |
| `no-item` | The parser found no item, and the line is not a header. |
| `digit-in-item` | A digit is left in the item (an amount the parser did not read). |
| `quantity-missing` | The line starts with a number, a fraction, or a number word, but no quantity was parsed. |
| `unknown-unit` | A quantity was parsed with no unit, and the next word is a short (1 or 2 letters) or dotted token that is not a known unit, or a known measure-like word we do not support (`inch`, `cm`, `knob`, `cube`, `scoop`, `wedge`, and a few more). |
| `bad-quantity` | A range runs backwards (`[1, 0.5]`) or the amount is zero or less. |
| `alternative` | The line has `or`, `and/or`, or a `word/word` slash outside a number range. |
| `multi-item` | The item contains `and` or `&`. |
| `compound-amount` | The line has `plus` or `+` followed by a number. |

`alternative`, `multi-item`, and `compound-amount` flag lines that may be parsed correctly. They are on purpose. A line such as `butter or olive oil` really needs a person (or Claude) to choose one item. The numbers below count these as "false alarms".

I added `bad-quantity` and tightened `compound-amount` (so `plus more for dusting` is no longer flagged) after the blind-set run. The blind-set flag numbers are therefore slightly less than blind.

### How well it works

Definitions: **Wrong** means quantity, unit, or item is wrong. **Caught** means wrong and flagged. **Slipped** means wrong and not flagged. **False alarms** means right but flagged. **Auto-accepted right** is the share of unflagged lines that are right.

Blind set:

| Candidate                           |    Flagged | Wrong | Caught | Slipped | False alarms | Auto-accepted right |
| ----------------------------------- | ---------: | ----: | -----: | ------: | -----------: | ------------------: |
| hand-rolled (this spike)            | 11 (14.1%) |    12 |      7 |       5 |            4 |               92.5% |
| parse-ingredient 3.2.0 (adapted)    | 15 (19.2%) |    27 |     13 |      14 |            2 |               77.8% |
| parse-ingredient 3.2.0 (as shipped) | 32 (41.0%) |    51 |     30 |      21 |            2 |               54.3% |
| @jclind/ingredient-parser 2.3.0     | 15 (19.2%) |    29 |     13 |      16 |            2 |               74.6% |
| ingredient-parser-ts 1.0.0          |   6 (7.7%) |    14 |      3 |      11 |            3 |               84.7% |
| hand-rolled + disagrees with ts     | 16 (20.5%) |    12 |     10 |       2 |            6 |               96.8% |

Design set:

| Candidate                           |    Flagged | Wrong | Caught | Slipped | False alarms | Auto-accepted right |
| ----------------------------------- | ---------: | ----: | -----: | ------: | -----------: | ------------------: |
| hand-rolled (this spike)            |  20 (8.8%) |     5 |      4 |       1 |           16 |               99.5% |
| parse-ingredient 3.2.0 (adapted)    | 39 (17.1%) |    61 |     29 |      32 |           10 |               83.1% |
| parse-ingredient 3.2.0 (as shipped) | 60 (26.3%) |   113 |     53 |      60 |            7 |               64.3% |
| @jclind/ingredient-parser 2.3.0     | 35 (15.4%) |    61 |     27 |      34 |            8 |               82.4% |
| ingredient-parser-ts 1.0.0          | 24 (10.5%) |    23 |     14 |       9 |           10 |               95.6% |
| hand-rolled + disagrees with ts     | 30 (13.2%) |     5 |      4 |       1 |           26 |               99.5% |

For the hand-rolled parser on the blind set:

- The rule flags 11 of 78 lines (14.1%).
- It catches 7 of 12 wrong parses and misses 5.
- Of the lines that pass without review, 92.5% are right.

The five that slipped are:

- `3 ribs celery, thinly sliced`: `ribs` read as part of the item.
- `1 (8-ounce) block feta cheese, crumbled`: same problem with `block`.
- `a few sprigs fresh thyme`: `few` read as part of the item.
- `1 pound boneless skinless chicken breasts, trimmed`: `boneless skinless` left in the item.
- `3 tablespoons freshly squeezed lemon juice`: `freshly squeezed` left in the item.

Three of the five have the same shape: an unknown word right after the amount (`ribs`, `block`, `few`), followed by more words. A rule for that shape might catch them. I did not add it, because I have no clean lines left to test it on.

Which reasons did the work (hand-rolled, both sets):

| Reason           | Lines flagged | Parse wrong | Parse right |
| ---------------- | ------------: | ----------: | ----------: |
| alternative      |             9 |           0 |           9 |
| bad-quantity     |             1 |           1 |           0 |
| compound-amount  |             5 |           0 |           5 |
| digit-in-item    |             7 |           7 |           0 |
| multi-item       |             8 |           2 |           6 |
| quantity-missing |             2 |           2 |           0 |
| unknown-unit     |             3 |           3 |           0 |

`digit-in-item`, `quantity-missing`, `unknown-unit`, and `bad-quantity` have **no** false alarms. Every line they flagged was wrong. The `alternative`, `multi-item`, and `compound-amount` flags are the source of most false alarms.

### Second opinion (optional)

Another idea is to flag a line when the hand-rolled parser and `ingredient-parser-ts` disagree. The last row of each flagging table shows the result.

- On the blind set it helps: 10 of 12 wrong parses caught, 2 slipped, 16 lines flagged (20.5%).
- On the design set it adds nothing: the same 4 of 5 caught, and 10 more false alarms.

The gain is real but small, and it needs the 5.4 MB dependency at parse time. I would **not** build it in for v1.

## Accuracy target for the real implementation

Measure against a sample of real recipe lines (see limits), not against these fixtures. The targets:

1. **At least 95% of lines fully right** (quantity, unit, and item) on a real sample of 300 or more lines.
2. **At least 98% of auto-accepted lines right.** An auto-accepted line is one the rule does not flag. This number matters most, because wrong lines that nobody reviews end up in grocery lists.
3. **No more than 15% of lines flagged.** More than that and review becomes a chore.
4. **Quantity at least 99%.** It is the most mechanical field. A wrong quantity breaks shopping amounts.

Today's blind-set numbers (84.6% right, 92.5% of auto-accepted lines right, 14.1% flagged) miss the first two targets. The gaps listed under "Failure shapes" and the five slipped lines are the first things to fix.

## Surprises

- **Tuning to your own examples costs about 13 points.** The hand-rolled parser scored 97.8% on the lines I wrote while building it and 84.6% on lines written afterward.
- **`ingredient-parser-ts` throws a `TypeError` on an empty string.** Blank lines must be dropped before parsing. The test in `src/adapters.test.ts` records this.
- **Quantity is easy and item is hard.** Teams often spend time on fractions and ranges, and the libraries already do those well.
- **The "second opinion" idea did not pay for itself** on the design set.
- **Header lines need their own check.** Two of the three libraries have no concept of them.

## Limits of this spike

- **The fixture set is hand-written and representative, not sampled from real pages.** I wrote every line. They mix the shapes in the issue. They do not match the real mix or frequency of shapes on recipe sites. Real lines will contain shapes I did not think of.
- **The same person wrote the fixtures and the parser.** The dev set favors the hand-rolled parser. The blind set is a partial fix. It was written by the same author, and from the same mental model.
- **The blind set is small.** 78 lines gives a margin of about 8 points (95% interval). Differences of a few points between candidates mean nothing.
- **The flag rule was designed on the dev set.** Two small changes were made after the blind-set run (see "Flagging rule"). There is no clean set left to test the rule.
- **Scoring and adapters also changed after the first blind-set run.** I fixed a bug that made any two unknown units compare as equal, added the `fluid_ounce` alias, and added the `parse-ingredient` options. The hand-rolled parser itself did not change.
- **The expected values follow my conventions.** Where to put size and prep words, how to treat `juice of 1 lemon`, and whether `diced tomatoes` is a product or a prep step are all choices. The lenient column shows the effect of one of them. Others are not measured.
- **Package sizes are not scored.** The app will need them (for stock and nutrition). The real parser should return a separate package-size field.
- **English only, US-style text.** No comma decimals, no non-English lines, no lines with several ingredients joined by `;`.
- **Libraries were tried with defaults plus a little tuning.** More tuning (custom unit lists, pre- and post-processing) might raise their numbers. I did the documented options for `parse-ingredient` and nothing for the others.
- **Timing is rough.** One machine, one run.
- **Item normalization is not done.** Plural forms (`eggs` and `egg`) are compared loosely. A real pipeline still needs to map items to canonical foods.

## How to reproduce

```bash
cd spikes/ingredient-parser
pnpm install
pnpm test                       # unit tests, fixture checks, and a check that this page matches the script
pnpm eval                       # prints every table on this page
pnpm eval --failures hand       # lists failures grouped by shape (try: pi, pi-raw, jclind, ts)
pnpm eval --set holdout         # one set only
```

If a number changes, run `pnpm eval` and paste the new tables into this page. The test `src/doc.test.ts` fails when the page and the script disagree.
