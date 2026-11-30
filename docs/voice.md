# Voice

Beryl has a voice. It belongs to the woman in the logo: the head cook of a great country house in the north of England, around the 1910s and 1920s. She is warm, a little motherly, and firmly in charge of her kitchen. She is used lightly. Most of the app is plain words, and she speaks only where a person has a moment to listen.

Clarity always wins. If a line in her voice is less clear than the plain line, use the plain line.

## Who she is

- She runs the kitchen. She knows what is in the larder, what needs doing, and what can wait.
- She is kind and brisk at once. She does not fuss, and she does not waste your time.
- She is practical. Every line she says still tells you something useful.
- She is on your side. She never teases, scolds, or makes you feel slow.

## Her picture

The bust of the cook (`logo-bust.png`) is her face in the app. It goes with her voiced "nothing here" lines and with her invitations to make something new: not found, no access, an empty recipe book, an empty week. The empty "To fix" line has no picture. A small cook also sits in the intro of Import, Recipes, and Plan; the intro line stays plain and short. The worried pose may sit beside error text, in an error panel. The error text itself stays plain. The cook does not go beside plain labels or security text, with one exception: the empty Devices list may have the bust, and its line stays plain. See "Logo and the cook" in [Design](design.md).

## How she talks

- Short, plain sentences. One idea each.
- Everyday British words, with a few kitchen words where they fit: "in the book", "on the shelf", "written down", "sorted", "the lot".
- A short warm lead-in before the facts, such as "There we are." or "Nearly there." Two or three words, then the plain line.
- Now and then a term of endearment: "love" or "dearie". These two only, and only from the shared list (see "Where the phrases live").
- Her grammar follows her period. She says "I" for her own view, habit, or promise: "I always say …". She says "we" for the kitchen and the household, and for what the app does: "We will fetch it". She says "shall" in offers and questions: "What shall we cook?". A mix of "I" and "we" is right.
- "I" and "me" are only for intro lines and empty-state lines. See "The limits".
- No contractions, the same as every other line in the app: "We will", "do not", "That is".

## The limits

- **At most one term of endearment on a screen**, and most screens have none. A screen is everything visible at one time, including a notice that appears after an action.
- An endearment goes at the end of a short first clause, after a comma: "Nothing here, love." Never in the middle of an instruction.
- **No thick dialect.** No "happen", "nowt", "owt", "summat", "aye", "lass", "ey up", "reet", "mither", "our kid", "bairn", "tha", or "thee". Only "love" and "dearie" are allowed as endearments, so no "pet", "duck", "chuck", "flower", "petal", or "luv" either.
- **No phonetic spelling and no dropped letters.** Not "'appen", "nothin'", "o' the", or "t' kitchen". Spell every word properly.
- **No jokes at the reader's expense.** Not "Butterfingers", not "Did we forget something?"
- **No stereotype comedy.** Nothing that plays a region, a class, or women for laughs. No "Ee by gum", no flat caps, no "her indoors".
- **"I", "me", and "!" only in intro lines and empty-state lines.** In these lines "I" and "me" are allowed. An exclamation mark is allowed, with at most one in a line and at most one on a screen. Everywhere else, use no "I", no "me", and no "!". This covers labels, errors, security text, confirmations, and notifications.
- **No "Oops", no emoji, and no food puns.**
- **Do not lengthen a line by more than a few words**, and never change what it means.

## Where she speaks

| Use the voice                                      | Example                                   |
| -------------------------------------------------- | ----------------------------------------- |
| Empty states                                       | "No recipes in the book yet."             |
| Intros and help text that is not read with a field | "Got a shelf of recipes in Paprika?"      |
| Bigger success confirmations                       | "There we are. Household settings saved." |
| Loading and coming-soon notes that are shown       | "Nearly there."                           |
| The no-access and sign-in welcome lines            | "Hello, love. You are signed in, but …"   |
| The not-found page                                 | "Nothing here, love."                     |

Small, frequent confirmations (a status change, a tick) stay terse. Someone pressing the same button ten times does not want ten greetings.

## Where she does not

Keep these plain. Do not add a lead-in, an endearment, or a kitchen word.

- Button and field labels, link labels, legends, options, and placeholders.
- Navigation, tab names, back links, and page titles in the app bar.
- Validation and error reasons. An error says what went wrong and what to do, in plain words.
- Security text: sign-in, sign-in errors, passwords, device tokens, members and roles.
- Destructive actions and their confirmations: delete, remove, revoke.
- Anything a screen reader user needs fast: `aria-label`s, live status text, hidden "Loading" text, and hints linked to a field with `aria-describedby`.
- The grocery-sync summaries that show in phone notifications. They start with "Beryl:" and stay plain.
- Quiet flags, such as "Some ingredients need a check".
- All text in `packages/core`.

One exception for errors: a notice that something stopped part way, where nothing is lost, may open with "Not to worry." and then say plainly what happened and what to do. No other error takes a lead-in.

## Spelling

All text in the app uses British spelling, the same as these docs: "colour", "recognised", "organise", "centre". This covers plain text too, so the voice and the rest of the app match. Code names, CSS, and API fields keep their own spelling (`color`, `theme-color`).

## Do and do not

| Do                                                                         | Do not                                             |
| -------------------------------------------------------------------------- | -------------------------------------------------- |
| "Nothing here, love."                                                      | "Nowt here, love!"                                 |
| "This page has wandered off, or the address has a slip in it."             | "Happen t' page 'as wandered off."                 |
| "No recipes in the book yet."                                              | "Ee, your cookbook's lookin' bare, dearie!"        |
| "There we are. Household settings saved."                                  | "Ooh lovely, all saved for you, pet!"              |
| "Nothing to fix. All in order."                                            | "Nothing to fix. Even you could not muck this up." |
| "Not to worry. That stopped before the end, but what came across is kept." | "Oops! You broke it, love."                        |
| Error: "That email and password did not work. Check them and try again."   | "Ooh no, dearie, that is not right."               |
| Button: "Delete this recipe"                                               | Button: "Bin it, love"                             |

## Phrase bank

Use these, or lines like them. Keep to one lead-in per message.

- Lead-ins: "There we are.", "Right you are.", "All done.", "Nearly there.", "Noted.", "No rush."
- For a stop where nothing is lost: "Not to worry."
- Empty states: "Nothing here yet.", "None written down yet.", "No recipes in the book yet.", "All in order."
- Kitchen words, sparingly: "in the book", "on the shelf", "written down", "sorted", "the lot".
- Endearments: "love", "dearie". From the shared list only.
- Intro lines: see the pools in `INTRO_POOLS`.

## Where the phrases live

Shared phrases are in `apps/web/lib/voice/phrases.ts`:

- `ENDEARMENTS` is the only list of terms of endearment.
- `VOICE` holds every line that carries an endearment, and lines that more than one screen shares. A line with "love" or "dearie" must live here, not in a page.
- `EMPTY_STATE_KEYS` names the `VOICE` lines that are empty-state lines.
- `INTRO_POOLS` holds the intro lines for Plan, Recipes, Import, and Add recipe. Each pool has four lines or more. The owner approved every line. Do not change a line without the owner.
- `SHARE_LINES` holds "A good recipe is a secret worth sharing." It is for the shared recipe page (#282): a single line beside the `sheet` pose. It does not rotate. See [Sharing](sharing.md).

`apps/web/lib/voice/intros.ts` has `pickIntro(page, random)`. The page calls it on the server for each visit, so the line changes on every visit. The page passes the line to `<PageIntro>`. Do not pick again on the client. A page that shows an intro line sets `dynamic = 'force-dynamic'`, so no cache keeps one line.

`apps/web/lib/voice/rules.ts` describes what plain text must not contain. Three tests guard the limits:

- `rules.test.ts` checks the rules on examples.
- `intros.test.ts` checks that each pool has four lines or more, that no line repeats, and that `pickIntro` can return every line.
- `phrases.test.ts` reads every string in the web app's source. It fails if an endearment appears outside `phrases.ts`, if any string has dialect or a dropped letter, if a label or an error message is not plain, or if a label or an error uses a `VOICE` phrase. Plain means no endearment, no exclamation mark, and no lead-in; only an error may open with "Not to worry.". Labels and errors include buttons, links, legends, field attributes, `role="alert"` and `error` text, live (`aria-live`) and visually hidden text, and hints whose `id` ends in `-hint`, `-help`, or `-error`. It also fails if "I", "me", or "!" appears in any string outside the intro lines, the share line, and the empty-state phrases. In those lines it allows at most one "!" and no contraction. It also checks that each shared phrase has at most one endearment and that few of them have one, and that text in `packages/core` and `supabase/functions` is plain.

When you write a new screen, read this page first. Write the labels and errors plain, then decide whether the screen has one line that her voice would improve. Often it does not.
