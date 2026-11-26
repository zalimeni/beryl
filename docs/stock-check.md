# Stock check

"Have it" in the grocery review cannot be permanent, because things run out. The review asks about stock items once every few days and remembers the answer until then (#376).

## What the person sees

In the review step (see [Grocery sync](grocery-sync.md#4-review)), each `pantry` group, and any other group whose last answer is "Have it", shows two choices: **Have it** and **Need it**.

- **Never answered, or the answer is old enough.** Nothing is selected. A line says "Not checked lately." A pantry group stays unticked until the person answers.
- **Answered within the interval.** The last answer is selected, and a line says "Have it, checked 3 days ago." (or "checked today", "checked yesterday"). "Have it" leaves the group unticked, so nothing is sent. "Need it" ticks it.
- **Pressing an answer** saves it at once, with the date, and sets the tick to match. The person can still tick or untick the group by hand for this send. A failed save shows an error and changes nothing.
- The **Fix** menu's **Have it** saves "Have it" in the same way for a group with a catalog ingredient. A group with no catalog ingredient cannot be remembered, so the button only unticks it for this send.

Admins and editors may answer. They are the only members.

## The ask-again rule

The rule is `stockState` in `packages/core/src/groceries/stock-check.ts`. It is pure, and its tests are table-driven.

- Days are calendar days in the household's time zone (the same zone that decides "today" elsewhere; empty means UTC).
- With an interval of N days, an answer given on day D is kept through day D + N - 1 and asked again on day D + N. With the default of 7, an answer given on Monday holds until the next Sunday, and the review asks again on the Monday after.
- An answer from the future (a clock that ran ahead) counts as today. An unreadable time counts as no answer. A bad setting falls back to 7.

The newest answer for an ingredient is the current one. A "Need it" is kept for the interval too: the group stays ticked without asking again, then asks again after.

## Data

- **`pantry_checks`**: `id` (uuid), `canonical_ingredient_id` (cascade on delete), `have`, `checked_at` (database time), `checked_by` (the caller). One row per answer, insert only. Row-level security is on: admins and editors read and insert. The insert right covers only `canonical_ingredient_id` and `have`, so a client cannot set the time or the member. Nobody updates or deletes a row through the API. `service_role` holds no right.
- **`household_settings.stock_check_days`**: 1 to 90, default 7 (database check). Edited on the Household settings page, "Ask about stock every (days)". See [Preferences](preferences.md).
- A table rather than a column on `canonical_ingredients`, so each answer keeps its date and member, a later per-ingredient interval can learn from the history, and an answer needs no update right on the catalog.
- A reset deletes the answers ([Reset](reset.md)).

## Next step

An interval for each ingredient (salt every few months, milk every week), with the household value as the default. It would add a nullable column on the catalog and use it in `stockState`. It is not built; it will be filed as its own issue when this lands.
