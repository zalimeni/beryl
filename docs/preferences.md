# Settings, preferences, and notes

This page explains the data that describes how a household cooks and eats. It covers three kinds of data, what each field means, who can change it, and how temporary notes expire.

## Nothing is hard-coded

This data lives in the database. It never lives in code.

- The code ships neutral defaults only. No value in the code, the seed data, the tests, or these docs describes any real household.
- The planner and the AI agent read these rows when they run. If you change a row, the next plan uses the new value.
- To change a tendency, edit the data in the app. Do not change the code.

When you add a new setting, add a column or a row for it. Do not add a constant to the code.

## Who can edit

| Role        | Household  | Preferences             | Notes                   |
| ----------- | ---------- | ----------------------- | ----------------------- |
| `admin`     | Read, edit | Read, add, edit, delete | Read, add, edit, delete |
| `editor`    | Read, edit | Read, add, edit, delete | Read, add, edit, delete |
| `groceries` | No access  | No access               | No access               |
| No row      | No access  | No access               | No access               |

Signed-out requests have no access either. The database enforces this with row-level security. The web pages only decide what to show.

Find the pages under Settings: `/settings/household` and `/settings/preferences`.

## The three kinds of data

### Household settings

There is exactly one settings row. The migration creates it. You can change it, but you cannot add a second row or delete it.

A field left empty means "not set". The planner then applies no limit for that field.

| Field                  | Meaning                                                                     | Default |
| ---------------------- | --------------------------------------------------------------------------- | ------- |
| `adults`               | How many adults the household cooks for. 0 or more.                         | Not set |
| `children`             | How many children the household cooks for. 0 or more.                       | Not set |
| `min_servings`         | The fewest servings a recipe should make. 1 or more.                        | Not set |
| `active_minutes_limit` | The most hands-on minutes a recipe may need to be suggested. 1 or more.     | Not set |
| `cooking_days`         | The weekdays you cook, as ISO numbers 1 (Monday) to 7 (Sunday). No repeats. | None    |
| `planning_day`         | The weekday you plan the week, 1 to 7.                                      | Not set |
| `option_count`         | How many choices any list of options shows. From 3 to 5.                    | 4       |
| `recency_window_days`  | Recipes cooked within this many days rank lower. 1 or more.                 | 21      |

`option_count` and `recency_window_days` always have a value. The form asks for them and does not accept an empty field.

### Standing preferences

A standing preference is a short rule in plain words. It stays until you delete it or turn it off.

| Field                     | Meaning                                                                                   |
| ------------------------- | ----------------------------------------------------------------------------------------- |
| `rule_text`               | The rule, up to 500 characters. Required.                                                 |
| `canonical_ingredient_id` | An ingredient the rule is about. Optional. It clears itself if the ingredient is deleted. |
| `rule_type`               | `reduce` (use it less) or `avoid_as_main` (avoid it as the main ingredient). Optional.    |
| `active`                  | Turn a rule off without deleting it. New rules are on.                                    |
| `created_by`              | Who added the rule. The database fills this in.                                           |

A rule type needs an ingredient. A rule with no ingredient has no rule type. If a rule loses its ingredient, its rule type is cleared too.

Neutral examples: "Prefer quick recipes on busy days." Or a rule about one ingredient, with the type `reduce`.

**Preferences guide which recipes are suggested. They never change the grocery list.** The grocery list always follows a recipe's ingredient list.

### Temporary notes

A temporary note is a short message for the planner, such as "Short on time this week". It has a note text of up to 500 characters and an expiry date. After that date, the note no longer applies.

You do not type the date. You choose "This week" or "Next week", and the app works out the date.

The `active_preference_notes` view lists only notes that have not expired. A note is active while its expiry date is today or later. Expired notes stay in the table until someone deletes them. The planner and the agent should read the view, not the table. The pages also read the view, so expired notes do not show.

## When a note expires

A week ends on a weekday. The rule is:

- If the household has a planning day, the week ends on the day before it.
- If there is no planning day, the week ends on Sunday.

For example, if the planning day is Saturday, a week runs from Saturday to Friday. If the planning day is Monday, a week runs from Monday to Sunday.

Then:

- **This week** expires on the last day of the current week. If today is the last day, the note expires today.
- **Next week** expires seven days after that.

The date is a plain calendar date. The code does no time zone maths. The browser sends the date as the person sees it, and the server checks that it is within one day of its own UTC date.

The database decides which notes are active using its own date, which is UTC on Supabase. So a note can drop off a few hours early or late for people far from UTC. A future setting for the household's time zone would fix this.

The code for this rule is `noteExpiry` and `weekEndsOnFor` in `packages/core/src/preferences/note-expiry.ts`.

## For developers

- The migration is `supabase/migrations/20261114213000_settings_preferences.sql`. Its tests are in `packages/db/src/preferences.test.ts`.
- `household_settings` has no insert or delete policy and no insert or delete grant. A boolean key with a check keeps it to one row.
- `created_by` is not writable through the API. It always records the caller.
- The row types in `apps/web/lib/supabase/types/preferences.ts` are temporary. Delete them once the generated database types include these tables.
- Input checks for the forms are in `apps/web/lib/preferences/validate.ts`. They mirror the database checks and give friendlier messages. The database still enforces every rule.
