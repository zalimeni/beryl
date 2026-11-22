-- Seed data. Nothing here is specific to any household.
--
-- The ingredient catalog that used to live here now ships as a migration,
-- supabase/migrations/20261116170000_starter_ingredient_catalog.sql, so a
-- hosted database gets it too (the Supabase GitHub integration applies
-- migrations, not this file). Add seed rows here only for data a
-- migration should not ship.
--
-- This file holds test data for local stacks and for the Supabase preview
-- branch of each pull request. It is how the Playwright tests get people
-- to sign in as (docs/testing.md). Everything below is synthetic:
--
--   * Two test people, one for each role. Their passwords are public
--     TEST-ONLY values, written in docs/testing.md. They guard nothing.
--   * A few made-up recipes with ingredient lines.
--
-- It also removes the old e2e-groceries account, if a preview branch
-- seeded before #303 still has one.
--
-- It must never put test accounts into a real database. Two guards:
--
--   1. The Supabase GitHub integration seeds a preview branch once, when
--      the branch is created. The hosted production project is not seeded
--      by it (see docs/testing.md for what the docs say and what the
--      owner should confirm).
--   2. Even if something ran this file on a database that already has
--      people in it, the block below does nothing. It only runs on an
--      empty `auth.users`.
--
-- The block also does nothing on the test-only shim that `@beryl/db` uses
-- (packages/db/src/supabase-shim.ts), which has no password column.

do $seed$
declare
  admin_id constant uuid := '00000000-0000-4000-8000-0000000e2e01';
  editor_id constant uuid := '00000000-0000-4000-8000-0000000e2e02';
  has_password_column boolean;
  person record;
begin
  select exists (
    select 1
    from information_schema.columns
    where table_schema = 'auth'
      and table_name = 'users'
      and column_name = 'encrypted_password'
  ) into has_password_column;

  if not has_password_column then
    raise notice 'seed: no auth.users password column, skipping test people';
    return;
  end if;

  -- The groceries role was dropped in #303. A preview branch seeded before
  -- that has a test account for it with no member row. Remove that one
  -- account, and only while it has no member row.
  delete from auth.users u
  where u.email = 'e2e-groceries@example.test'
    and not exists (select 1 from public.members m where m.user_id = u.id);

  if exists (select 1 from auth.users) then
    raise notice 'seed: auth.users is not empty, skipping test people';
    return;
  end if;

  for person in
    select * from (values
      (admin_id, 'e2e-admin@example.test', 'beryl-e2e-admin-test', 'admin', 'Test Admin'),
      (editor_id, 'e2e-editor@example.test', 'beryl-e2e-editor-test', 'editor', 'Test Editor')
    ) as v (id, email, password, role, display_name)
  loop
    -- The columns and the empty-string tokens follow what the Supabase
    -- Auth server expects. A NULL token makes sign-in fail.
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password,
      email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
      created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change
    ) values (
      '00000000-0000-0000-0000-000000000000', person.id,
      'authenticated', 'authenticated', person.email,
      extensions.crypt(person.password, extensions.gen_salt('bf')),
      now(), '{"provider": "email", "providers": ["email"]}', '{}',
      now(), now(),
      '', '', '', ''
    );

    insert into auth.identities (
      id, user_id, provider_id, provider, identity_data,
      last_sign_in_at, created_at, updated_at
    ) values (
      gen_random_uuid(), person.id, person.id::text, 'email',
      jsonb_build_object(
        'sub', person.id::text,
        'email', person.email,
        'email_verified', true
      ),
      now(), now(), now()
    );

    insert into public.members (user_id, role, display_name)
    values (person.id, person.role::public.member_role, person.display_name);
  end loop;
end
$seed$;

-- Everything below depends on the seed's own test people. The block above
-- adds them only to an empty auth.users, so on a database with real
-- accounts, or where the block was skipped, nothing below is added. An
-- empty recipes table is not enough reason: production has one today.

-- The household settings row. A migration already inserts it. This is a
-- safety net for a database that lost it. It leaves an existing row alone.
insert into public.household_settings (id)
select true
where exists (select 1 from auth.users where email = 'e2e-admin@example.test')
on conflict (id) do nothing;

-- Synthetic recipes. Only when the test people exist and the book is empty,
-- so a second run, or a database with real recipes, gets nothing added.
do $recipes$
declare
  soup_id constant uuid := '00000000-0000-4000-8000-0000000e2e11';
  bake_id constant uuid := '00000000-0000-4000-8000-0000000e2e12';
  salad_id constant uuid := '00000000-0000-4000-8000-0000000e2e13';
begin
  if not exists (select 1 from auth.users where email = 'e2e-admin@example.test') then
    raise notice 'seed: no test people, skipping test recipes';
    return;
  end if;
  if exists (select 1 from public.recipes) then
    raise notice 'seed: recipes is not empty, skipping test recipes';
    return;
  end if;

  insert into public.recipes (
    id, title, source_name, servings, steps, active_minutes,
    unattended_minutes, role, status, tags, reviewed_at
  ) values
    (
      soup_id, 'Test lentil soup', 'Test kitchen', 4,
      array['Soften the onion in the oil.', 'Add the lentils, stock and carrot.', 'Simmer until soft, then season.'],
      15, 30, 'prep', 'keep', array['soup', 'weeknight'], now()
    ),
    (
      bake_id, 'Test tray bake', 'Test kitchen', 6,
      array['Heat the oven to 200C.', 'Toss everything in oil and roast for 40 minutes.'],
      10, 40, 'either', 'keep', array['tray bake'], now()
    ),
    (
      salad_id, 'Test bean salad', 'Test kitchen', 2,
      array['Drain the beans.', 'Mix everything and serve.'],
      10, 0, 'quick', 'to_try', array['salad', 'quick'], now()
    );

  insert into public.recipe_ingredients
    (recipe_id, position, original_text, quantity, unit)
  values
    (soup_id, 0, '1 tbsp olive oil', 1, 'tbsp'),
    (soup_id, 1, '1 onion, chopped', 1, null),
    (soup_id, 2, '250 g red lentils', 250, 'g'),
    (soup_id, 3, '1 carrot, diced', 1, null),
    (soup_id, 4, '750 ml vegetable stock', 750, 'ml'),
    (bake_id, 0, '500 g potatoes, cubed', 500, 'g'),
    (bake_id, 1, '2 red peppers', 2, null),
    (bake_id, 2, '2 tbsp olive oil', 2, 'tbsp'),
    (bake_id, 3, '1 tsp paprika', 1, 'tsp'),
    (salad_id, 0, '400 g tin white beans', 400, 'g'),
    (salad_id, 1, '1 lemon, juiced', 1, null),
    (salad_id, 2, 'handful of parsley', null, null);
end
$recipes$;
