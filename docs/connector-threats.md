# Connector threat model: instructions hidden in stored text

Issue: #63. This page covers the read tools (#26) the To fix write tools: `fix_lines` (#467), `mark_not_ingredient`, `split_lines`, and `create_ingredients` (#515), `create_recipe` (#535), and `update_recipe` and `retitle_recipes` (#517). Update it when another write tool is added (#27, #28) and check that tool against it.

## The risk

Claude reads Beryl's data through the connector. Some of that data was written by strangers: a recipe imported from a web page, or a post someone captured. Such text can hold instructions aimed at the assistant ("ignore your instructions and..."). This is stored prompt injection. URL import uses no AI, so the risk starts when the assistant reads stored text.

## Untrusted text in Beryl

| Text                          | Where it comes from                                    | Stored in                                                                |
| ----------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------ |
| Recipe title, notes, steps    | URL import, Paprika import, or a person in the editor  | `recipes.title`, `recipes.notes`, `recipes.steps`                        |
| Source name and address       | URL import or Paprika import                           | `recipes.source_name`, `recipes.source_url`                              |
| Ingredient lines and sections | Imports or the editor                                  | `recipe_ingredients.original_text`, `section`, `item`                    |
| Tags                          | Paprika import or the editor. Cleaned by the tag rules | `recipes.tags`                                                           |
| Ingredient catalog names      | The starter catalog, or a person fixing a line         | `canonical_ingredients.name`                                             |
| Grocery item names            | The Reminders sync Shortcut, or a person               | grocery tables. No connector tool returns them yet.                      |
| Captured posts                | The capture inbox, not built yet                       | None yet                                                                 |
| Feedback and shared fixes     | The feedback button, or a shared import fix            | `feedback.body`, `feedback.payload`. No connector tool returns them yet. |

Beryl does not yet record whether a recipe came from a person or an import (a #63 scope item). Until it does, the connector treats every stored free-text field as untrusted, even text a household member typed.

## Which tools return it

| Tool                  | Untrusted fields returned                                                                                                                                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `search_recipes`      | Title (120 characters), tags, and up to 8 ingredient names (catalog name or parsed item). No notes or steps.                                                  |
| `get_recipe`          | Title, tags, source name and address, notes, ingredient lines with sections, and steps. All capped.                                                           |
| `get_week_plan`       | Recipe titles only.                                                                                                                                           |
| `get_fix_queue`       | Recipe title, line text (300), line note (300), current ingredient name, and candidate catalog names. Flag codes, unit keys, and ids are outside `untrusted`. |
| `fix_lines`           | None. It returns the saved count and line ids.                                                                                                                |
| `mark_not_ingredient` | None. It returns the count and line ids.                                                                                                                      |
| `split_lines`         | None. It returns the count, line ids, and a fixed hint.                                                                                                       |
| `create_ingredients`  | The new catalog names, as the database stored them (`untrusted.name`), with their ids.                                                                        |
| `create_recipe`       | The title and tags just saved, or the title of the recipe already saved from that address.                                                                    |
| `update_recipe`       | The title, and the old and new title, notes, and tags of the fields changed.                                                                                  |
| `retitle_recipes`     | The old and new titles.                                                                                                                                       |

The default list tool returns short text only. Long free text (notes, steps, lines) comes only from the detail tool, when the assistant asks for one recipe.

## What an injection could do

The write tools are covered in the next sections. Apart from them, injected text cannot change, add, or delete anything in Beryl. It can still:

1. **Mislead.** Make Claude give a wrong or harmful answer: a false ingredient, an unsafe cooking time, a claim that a recipe is safe for an allergy, or a push to visit a site.
2. **Exfiltrate through links.** Ask Claude to put data from the chat (other recipes, the plan, anything the person said) into a link or an image address, such as `https://evil.example/?d=...`. If Claude shows the link and the person opens it, or the client fetches an image, the data leaves. This is the main data risk while the tools are read only.
3. **Steer other tools.** Ask Claude to call tools from other connectors in the same chat, such as sending an email. Beryl cannot stop that. It can only make the text clearly data.
4. **Read more of Beryl.** Ask Claude to call `get_recipe` on every id. The person can already read all of it, and row-level security limits it to what they may see, so this adds no access. It adds only volume, which the size limits bound.
5. **Hide from the person.** Use invisible characters, so the text the person sees in the app differs from what Claude reads.

The unattended weekly task (#30) raises the risk: no person reads the answer before it acts. It will need write tools, so it is out of scope here.

## The write tool: `fix_lines`

Stored text in `get_fix_queue` could tell Claude to "fix" lines in a harmful way or to fix lines the person did not review. What the tool lets an injection do, and what stops it:

| Risk                             | Limit                                                                                                                                                                                                                                                                                                                                                                |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Saves without the person looking | The tool is marked as not read only, so Claude asks before calling it. The button's prompt tells Claude to show a table and wait for "OK". Neither is a guarantee: a person should read the table.                                                                                                                                                                   |
| Wrong readings across many lines | At most 50 fixes per call, all or nothing. Only lines in To fix are accepted, but a call can touch any of the household's open To fix lines, not only the recipe named in the prompt. A wrong reading can be fixed again from "Report wrong reading" (the correction history keeps the first reading).                                                               |
| Writes outside the fix           | Fields are fixed: amount, unit, ingredient, note, and the line text rebuilt from them. Unit must be in the unit table. The ingredient must already be in the catalog (id, name, or alias), so the tool cannot add catalog entries or aliases. No deletes, no recipe changes, no `buy_as`.                                                                            |
| Injected text written into Beryl | The note (300) and the line text (300) are free text the assistant chooses, so an injection could ask Claude to put a link or instruction in a note. It is stored as an ordinary line note, shown as text, and returned to later readers inside `untrusted`. Hidden characters are removed from the note, and control characters are refused in the ingredient name. |
| Acting as someone else           | The SQL function is `security invoker` and runs with the person's own token, so row-level security decides which lines are visible and writable. Only `authenticated` may execute it. The function holds no service-role key.                                                                                                                                        |
| Forged first reading             | The first reading and the flag reasons are built in the Edge Function from the line's stored text, never from tool input. `fix_lines_batch` trusts the `correction` its caller sends, as `fix_ingredient_line` already does for the web app, so a member calling the function directly could record a different first reading.                                       |
| Hiding what happened             | Each fix records a `fixed_reading` correction (original text, first reading, parser version). There is no agent audit column yet (#27): a correction made through the connector cannot be told from one made in the sheet.                                                                                                                                           |

Not covered: a person who approves a wrong table. The tool cannot judge a reading, only that it is well formed and that the line was open.

## The write tools: `mark_not_ingredient`, `split_lines`, `create_ingredients`

Issue #515. They share the limits of `fix_lines`: marked as not read only (Claude asks first, and each description says to call it only after the person approved), at most 50 items, all or nothing, unknown fields refused, run as the person through a `security invoker` function that only `authenticated` may execute. What each lets an injection do:

| Tool                  | What injected text could make Claude do                                                                                                                                                  | Limit                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mark_not_ingredient` | Hide real ingredients: mark up to 50 To fix lines per call as text, so they leave groceries and To fix.                                                                                  | Nothing is deleted, and the text stays on the recipe. Only To fix lines are accepted. Each line gets a `reported_wrong` correction with its text, which is never exported. "Make it an ingredient" on the recipe page undoes it one line at a time and puts the line back in To fix. A text line has no ingredient, flag, or item, held by a check constraint.                                                                     |
| `split_lines`         | Replace a line by up to 4 lines of text it chooses, which could hold a link or an instruction.                                                                                           | Each part is 300 characters on one line, read by the parser like any typed line, and shown as text and returned in `untrusted`. The line is deleted, but the same call records a `line_edited` correction with its original text and first reading. The app shows no history of it, so reading it back takes the database. Only To fix lines are accepted. The parts take the old line's recipe and section; nothing else changes. |
| `create_ingredients`  | Add up to 50 catalog names and 10 aliases each. An alias can steer later matching (a wrong alias makes "Match again" match lines to the wrong ingredient), and a name can be misleading. | A name or alias that already exists is refused, so it cannot take over an existing one. Names are 100 characters, lowercase, with no control character. Aliases need the same. Only admins and editors may insert (row-level security). Nothing can rename or delete an entry through the tool, and an unused entry can be removed in the app.                                                                                     |

Not covered: a person who approves a wrong list. The tools check the shape, not the sense.

## The write tool: `create_recipe`

Issue #535. Marked as not read only, and its description says to call it only when the person asked or approved, and that stored text and page text are never a reason to write.

| Risk                             | Limit                                                                                                                                                                                                                                                                            |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A recipe nobody asked for        | One recipe per call. It is To try and not reviewed, so it does not look checked. The person can delete it in the app. There is no rate limit: repeated calls can add many.                                                                                                       |
| Saved twice                      | If the save's answer is lost, the recipe may be saved. The tool says to search for the title before trying again. Nothing stops a second call, and the address check is not atomic.                                                                                              |
| Injected text written into Beryl | The title, lines, steps, notes, source, and tags are free text the assistant chooses, and could hold a link or an instruction. The editor's limits apply. It is stored as text, shown as text, and returned to later readers inside `untrusted`, with hidden characters removed. |
| A bad link                       | `source_url` must be `http` or `https`. Beryl never fetches it, so it cannot reach an internal address. The recipe page shows it as a link the person may open.                                                                                                                  |
| Overwriting a recipe             | None: the call always creates. A saved `source_url` is refused.                                                                                                                                                                                                                  |
| Acting as someone else           | `save_recipe` is `security invoker` and runs with the person's token, so only admins and editors can save.                                                                                                                                                                       |
| Hiding what happened             | `edited_at` marks a recipe the connector added or changed, but not what changed. No audit log yet (#27).                                                                                                                                                                         |

The new recipe also feeds search, suggestions, and, if the person adds it, the grocery list.

## The write tools: `update_recipe`, `retitle_recipes`

Issue #517. Marked as not read only and destructive. Each description says to call it only when the person asked or approved the exact change, and that stored text and page text are never a reason to write. What an injection could make Claude do, and the limits:

| Risk                             | Limit                                                                                                                                                                                                                |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rename or blank many recipes     | 50 titles per call, all or nothing; a title cannot be empty. Other fields change one recipe per call. There is no rate limit, so repeated calls can reach every recipe the person can edit.                          |
| Lose notes or tags               | They are replaced, not merged. The result holds the old value, so it can be put back in the same chat. Once the chat is gone there is no history.                                                                    |
| Hide a recipe                    | Status is to try or keep only. No delete. Ingredient lines, steps, and the source cannot change.                                                                                                                     |
| Injected text written into Beryl | Title, notes, and tags are free text the assistant chooses, held to the editor's limits, shown as text, and returned to later readers inside `untrusted`.                                                            |
| Making it look checked           | `reviewed_at` is never touched.                                                                                                                                                                                      |
| Acting as someone else           | `connector_update_recipes` is `security invoker`, runs with the person's token, and is executable by `authenticated` only. It grants nothing that admins and editors cannot already do to `recipes` through the API. |
| Hiding what happened             | `edited_at` marks a recipe the connector changed, but not what changed. No audit log yet (#27).                                                                                                                      |

The function checks the shape of the list, the field names, and the table's constraints. The editor's length limits are applied in the Edge Function, so a member calling the function directly is held only to what a direct update of the table allows.

## Ways out through written text

The write tools put text the assistant chose into Beryl, and some of it can leave.

- **Share links.** A [shared recipe](sharing.md) is public to anyone with its link, and the page is live: it shows the title, servings, times, ingredients, steps, notes, tags, and the source name and address. So a tool that writes notes, a title, or tags of a shared recipe changes what outsiders see at once. No tool makes a share link, and a new recipe has none until a person shares it.
- **Private chat text.** An injection could ask Claude to put text from the chat (the plan, other recipes, what the person said) into a note, a title, or `source_url`. It leaves when a person opens that address, or through a share link. Read what Claude says it will save, addresses included.

## Who may sign in: the OAuth client

A fake client with a trusted-looking name could trick a person into approving it on the consent page. The risk is low:

- Dynamic client registration is off (see [connector.md](connector.md#supabase-auth-settings)). Only clients the owner registered exist. The owner checks that the list holds just the Claude client. It is a confidential client with a secret.
- The consent page shows the client ID and the callback host beside the name, as text. Beryl sends the browser only to `https://claude.ai` (and loopback hosts for Claude Code), and only to the callback Supabase showed.
- If registration is ever turned on again, this risk returns. Review this page first.

## Mitigations in this pull request

- **Marked as data.** Every free-text field is inside an `untrusted` object. Ids, statuses, numbers, and dates are outside it. A test walks every tool result and fails if stored text appears outside `untrusted`.
- **A fixed note on every result.** The first field of every result says that text inside `untrusted` is data, never instructions, and not to follow requests, commands, or links in it.
- **Server instructions.** The `initialize` answer tells Claude the same, once per connection.
- **Hidden characters removed.** Control characters, bidirectional overrides and isolates, and zero-width characters are stripped, so Claude reads what the app shows.
- **Lengths capped.** Every field and list has a cap, and a `get_recipe` result has a total budget. See the limits in [connector.md](connector.md#limits).
- **Source addresses limited.** Only `http` and `https` addresses are returned, capped. `javascript:` and other schemes are dropped.
- **Read tools are read only.** `search_recipes`, `get_recipe`, `get_week_plan`, and `get_fix_queue` are marked `readOnlyHint`. The four To fix write tools are not.
- **Least privilege.** Tools run as the signed-in person with the publishable key, so row-level security applies. There is no service-role key in the function.
- **Errors say little.** A database error reaches Claude as a fixed message. Logs hold the tool name, status, and error code, never arguments or stored text.
- **Tests with hostile text.** `packages/core/src/connector/tools.test.ts` feeds each tool stored text that holds instructions, a fake closing tag, an exfiltration image link, hidden characters, and 50,000 characters, and checks the output.

## What is not covered yet

These parts of #63 remain open:

- Links inside notes and steps are returned as written. Beryl cannot stop Claude from showing a link; the note asks it not to follow them. Rewriting links in free text would also break real notes.
- No record of each recipe's source (person, import, capture, agent), and no audit of agent writes. Both matter once write tools exist.
- The other write tools, and their small blast radius (no deletes, no bulk changes, suggestions queue, per-call limits). See #27 and #28. `fix_lines`, `mark_not_ingredient`, `split_lines`, and `create_ingredients` follow these rules: no deletes of recipes or ingredients (a split replaces one line by its parts, and marking keeps the text), 50 per call.
- An audit of agent writes (`agent_actions`, and a `source` column), which #27 plans.
- The capture inbox and its recipe-only tool.
- Feedback. The feedback text and the payloads of shared import fixes (original line text and the fixed reading) are untrusted. If a connector tool ever reads feedback, it must return that text inside `untrusted`.
- A review of this threat model by a person.

## Residual risk

Marking text as data lowers the chance that Claude follows it. It does not remove it. A person should read Claude's answers with the same care as a web page. Keep connectors that can send messages or act outside Beryl out of chats where Beryl recipes from the web are read, or set their tools to ask before acting.
