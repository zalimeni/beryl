-- Remember when the household time zone was filled in from a browser.
--
-- The web app now fills an empty time zone from the first admin's browser
-- (and from an admin or editor's browser later, if it is still empty). The
-- Household page says so, so the household knows where the value came from.
--
-- 'browser' means the app filled it in from a browser. 'household' means a
-- person saved a different value on the Household page, including clearing
-- it on purpose, so the app must not fill it in again. Null means nobody has
-- chosen yet. The app fills a zone only while both columns are null.
--
-- No function, no policy, and no new table. The existing update policy on
-- household_settings (admins and editors) already covers the column. The
-- "only fill when empty" rule is a conditional update in the app
-- (`where timezone is null and timezone_source is null`), which Postgres runs atomically.

alter table public.household_settings add column timezone_source text;

alter table public.household_settings
  add constraint household_settings_timezone_source_known
    check (timezone_source in ('browser', 'household'));

comment on column public.household_settings.timezone_source is
  'Where the time zone came from. ''browser'': the web app filled it in from a browser. ''household'': a person saved a different value on purpose, so the app never fills it in again. Null: nobody has chosen yet.';

-- Select is already granted on the whole table. The default privileges in
-- public grant the API roles nothing, so grant update on this column the
-- same way as the other settings columns, but not to service_role.
-- authenticated only: the repo rule is that service_role gets no table right.
grant update (timezone_source) on table public.household_settings to authenticated;
