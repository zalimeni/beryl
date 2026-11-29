# Settings, preferences, and notes

This page explains the data that describes how a household cooks and eats. It covers three kinds of data, what each field means, who can change it, and how temporary notes expire.

## Nothing is hard-coded

This data lives in the database. It never lives in code.

- The code ships neutral defaults only. No value in the code, the seed data, the tests, or these docs describes any real household.
- The planner and the AI agent read these rows when they run. If you change a row, the next plan uses the new value.
- To change a tendency, edit the data in the app. Do not change the code.

When you add a new setting, add a column or a row for it. Do not add a constant to the code.

## Who can edit

| Role     | Household  | Preferences             | Notes                   |
| -------- | ---------- | ----------------------- | ----------------------- |
| `admin`  | Read, edit | Read, add, edit, delete | Read, add, edit, delete |
| `editor` | Read, edit | Read, add, edit, delete | Read, add, edit, delete |
| No row   | No access  | No access               | No access               |

Signed-out requests have no access either. The database enforces this with row-level security. The web pages only decide what to show.

Find the pages under Settings: `/settings/household` and `/settings/preferences`.

## The three kinds of data

### Household settings

There is exactly one settings row. The migration creates it. You can change it, but you cannot add a second row or delete it.

A field left empty means "not set". The planner then applies no limit for that field.

| Field                  | Meaning                                                                                                                                                                     | Default       |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `adults`               | How many adults the household cooks for. 0 or more.                                                                                                                         | Not set       |
| `children`             | How many children the household cooks for. 0 or more.                                                                                                                       | Not set       |
| `min_servings`         | The fewest servings a recipe should make. 1 or more.                                                                                                                        | Not set       |
| `active_minutes_limit` | The most hands-on minutes a recipe may need to be suggested. 1 or more.                                                                                                     | Not set       |
| `cooking_days`         | The weekdays you cook, as ISO numbers 1 (Monday) to 7 (Sunday). No repeats.                                                                                                 | None          |
| `planning_day`         | The weekday you plan the week, 1 to 7.                                                                                                                                      | Not set       |
| `timezone`             | The household's time zone, as an `Area/City` name. See [Time zone](#time-zone).                                                                                             | Not set (UTC) |
| `option_count`         | How many choices any list of options shows. From 3 to 5.                                                                                                                    | 4             |
| `recency_window_days`  | Recipes cooked within this many days rank lower. 1 or more.                                                                                                                 | 21            |
| `stock_check_days`     | The grocery review asks about stock again after this many days. 1 to 90 (#376).                                                                                             | 7             |
| `stock_mode`           | How the grocery review treats stock: `smart` (ask when due, use the estimate), `always` (ask every review), `never` (no question, no estimate). Edited on Household (#436). | `smart`       |
| `ask_leftovers`        | Ask "Leftovers?" after a weeknight meal is marked Cooked (#372). On or off.                                                                                                 | Off           |

**Household size (#372)** is `adults` plus `children`. There is no separate size field. When neither is set, or both are 0, no size is known. The leftovers prompt uses it: see [plan.md](plan.md), "Leftovers prompt".

`option_count` and `recency_window_days` always have a value. The plan picker uses them to rank its suggestions: see [plan.md](plan.md). The form asks for them and does not accept an empty field.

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

## Time zone

The household has one time zone. It decides what "today" means. A day starts and ends at midnight in that zone.

- Set it on the Household page. Type a name in the form `Area/City`, or pick one from the list. The button "Use this device's time zone" fills in the zone your browser reports. It needs JavaScript. The form works without it.
- Leave it empty to use UTC. If you save the form with the zone empty, that is recorded as your choice and the app does not fill it in again.
- You do not have to set it. The app fills an empty zone from a browser, once, and never overwrites a value that is set:
  - When the first admin claims the household on the No access page, the browser sends its zone with the claim.
  - Later, when an admin or an editor opens any page while the zone is empty and nobody has chosen a value, their browser sends its zone (once per browser session). The server checks the name against the IANA list (`Intl.supportedValuesOf('timeZone')`, plus `UTC`) and saves the canonical name. Admins and editors may both do this. The app never overwrites a set zone when it fills one in. That is app behaviour only: admins and editors can still change the zone directly on the Household page, with the same rights as before.
  - The Household page says when the zone was filled in from a browser. `household_settings.timezone_source` records it: `browser` (the app filled it in), `household` (a person saved a different value or cleared it, so the app never fills it again), or empty (nobody has chosen yet). The fill is a single update that matches only an empty row, so two browsers cannot overwrite each other.
- The page accepts a name in any letter case, and well-known aliases such as `Asia/Kolkata` or `US/Pacific`. It saves the canonical name that the runtime reports, so `Asia/Kolkata` is saved as `Asia/Calcutta`. A UTC offset such as `+05:00` is not a name and is refused.
- The database accepts only real time zone names. If the page or the database refuses the name, nothing is saved and you see a message under the field.
- Only admins and editors can read or change it.

Today, the time zone affects temporary notes:

- When you add a note, the server works out today's date in the household's time zone. It then works out the expiry date from that.
- The `active_preference_notes` view hides a note once its expiry date is before today in the household's time zone.

So a note lasts until the end of its last day, as the household lives it. It does not drop off early or late because of UTC.

Changing the time zone moves "today" at once. A note that expires today may show or hide right away, depending on the new zone.

Later features that need a date, such as meal plans and the cooked log, should use the same rule. In the database, call `public.household_today()`. In the web app, call `localDate` from `@beryl/core`.

### How the database finds today

`public.household_today()` returns the current date in the household's time zone. It returns the UTC date when no zone is set.

It runs as the caller. So it can only read the settings row if the caller may read it. Admins and editors can. Any other caller gets the UTC date. This matters little today, because only admins and editors reach the notes. Keep it in mind when you call it from a new place.

Only signed-in users can run it. Signed-out requests and the secret key cannot.

## When a note expires

A week ends on a weekday. The rule is:

- If the household has a planning day, the week ends on the day before it.
- If there is no planning day, the week ends on Sunday.

For example, if the planning day is Saturday, a week runs from Saturday to Friday. If the planning day is Monday, a week runs from Monday to Sunday.

Then:

- **This week** expires on the last day of the current week. If today is the last day, the note expires today.
- **Next week** expires seven days after that.

The date is a plain calendar date, such as `2026-11-22`. "Today" is the date in the household's time zone, or in UTC if none is set. See [Time zone](#time-zone). The browser does not send a date.

The code for this rule is `noteExpiry` and `weekEndsOnFor` in `packages/core/src/preferences/note-expiry.ts`. The code that finds today's date is `localDate` in `packages/core/src/preferences/local-date.ts`.

## For developers

- The migration is `supabase/migrations/20261115030000_settings_preferences.sql`. Its tests are in `packages/db/src/preferences.test.ts`.
- The time zone is in `supabase/migrations/20261115060000_household_timezone.sql`. It adds the `timezone` column, a trigger that checks the name, `household_today()`, and the new `active_preference_notes` view. Its tests are in `packages/db/src/household-timezone.test.ts`.
- `timezone_source` is in `supabase/migrations/20261129145000_household_timezone_source.sql`. It adds one column and a column grant, with no function and no new policy. Its tests are in `packages/db/src/household-timezone-source.test.ts`.
- A check constraint cannot read the list of time zones, because that list is system data and not immutable. So a trigger checks the name against `pg_catalog.pg_timezone_names`. Two plain check constraints also keep the value non-blank and at most 64 characters.
- The trigger does not re-check a value that did not change. A time zone that a later database version drops cannot block edits to other settings.
- PGlite cannot set the clock. The tests pin the time by installing a copy of the real `household_today()` body with `now()` replaced by a fixed time.
- `localDate` uses `Intl`. It accepts any name `Intl` knows. The form offers names from `Intl.supportedValuesOf('timeZone')` plus `UTC`. That list holds canonical names only, so it has `Asia/Calcutta` and not `Asia/Kolkata`. `canonicalTimeZone` asks `Intl` for the canonical name of whatever was typed, so aliases and case differences are accepted and no alias table is kept. The database accepts both the alias and the canonical name.
- `household_settings` has no insert or delete policy and no insert or delete grant. A boolean key with a check keeps it to one row.
- `created_by` is not writable through the API. It always records the caller.
- The row types in `apps/web/lib/supabase/types/preferences.ts` are temporary. Delete them once the generated database types include these tables.
- Input checks for the forms are in `apps/web/lib/preferences/validate.ts`. They mirror the database checks and give friendlier messages. The database still enforces every rule.
