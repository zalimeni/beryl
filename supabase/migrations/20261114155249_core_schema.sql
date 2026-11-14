-- Core schema: recipes, recipe ingredients, canonical ingredients.
--
-- Row-level security and auth references are intentionally absent here.
-- They are added by a later migration.

-- ---------------------------------------------------------------------
-- Enum types
-- ---------------------------------------------------------------------

create type recipe_role as enum ('prep', 'quick', 'either');
comment on type recipe_role is
  'When a recipe fits: a batch prep session, a quick weeknight cook, or either.';

create type recipe_status as enum ('to_try', 'keep', 'retired');
comment on type recipe_status is
  'Lifecycle of a recipe: not yet cooked, kept in rotation, or retired.';

create type food_group as enum (
  'vegetable',
  'fruit',
  'grain',
  'protein',
  'dairy',
  'legume',
  'nut_seed',
  'fat_oil',
  'herb_spice',
  'sweetener',
  'condiment',
  'beverage',
  'other'
);
comment on type food_group is
  'Food group used for variety and nutrient-coverage analysis.';

create type shelf_life_class as enum ('staple', 'long_life', 'perishable');
comment on type shelf_life_class is
  'How long an ingredient keeps: always on hand, keeps for weeks, or spoils soon.';

-- ---------------------------------------------------------------------
-- Shared trigger function
-- ---------------------------------------------------------------------

create function set_updated_at() returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
comment on function set_updated_at() is
  'Trigger function that stamps updated_at with the current time on update.';

-- ---------------------------------------------------------------------
-- canonical_ingredients
-- ---------------------------------------------------------------------

create table canonical_ingredients (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  food_group food_group not null default 'other',
  shelf_life_class shelf_life_class not null default 'long_life',
  nutrient_ref text,
  grams_per_unit jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint canonical_ingredients_name_lowercase
    check (name = lower(name)),
  constraint canonical_ingredients_grams_per_unit_object
    check (jsonb_typeof(grams_per_unit) = 'object')
);

comment on table canonical_ingredients is
  'One row per distinct ingredient, independent of how a recipe words it.';
comment on column canonical_ingredients.name is
  'Lowercase singular name, for example "tomato". Unique.';
comment on column canonical_ingredients.nutrient_ref is
  'Identifier in an external nutrient database. Null when not mapped.';
comment on column canonical_ingredients.grams_per_unit is
  'JSON object mapping a unit name to grams, for example {"cup": 240}. Used to convert recipe quantities to weight.';

create trigger canonical_ingredients_set_updated_at
  before update on canonical_ingredients
  for each row execute function set_updated_at();

-- ---------------------------------------------------------------------
-- ingredient_aliases
-- ---------------------------------------------------------------------

create table ingredient_aliases (
  id uuid primary key default gen_random_uuid(),
  canonical_ingredient_id uuid not null
    references canonical_ingredients (id) on delete cascade,
  alias text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ingredient_aliases_alias_lowercase
    check (alias = lower(alias))
);

comment on table ingredient_aliases is
  'Alternate names that resolve to a canonical ingredient.';
comment on column ingredient_aliases.alias is
  'Lowercase alternate name, for example "scallion" for "green onion". Unique across all ingredients.';

create index ingredient_aliases_canonical_ingredient_id_idx
  on ingredient_aliases (canonical_ingredient_id);

create trigger ingredient_aliases_set_updated_at
  before update on ingredient_aliases
  for each row execute function set_updated_at();

-- ---------------------------------------------------------------------
-- recipes
-- ---------------------------------------------------------------------

create table recipes (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  source_name text,
  source_url text,
  servings integer,
  steps text[] not null default '{}',
  notes text,
  active_minutes integer,
  unattended_minutes integer,
  role recipe_role not null default 'either',
  status recipe_status not null default 'to_try',
  rating smallint,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint recipes_title_not_empty
    check (length(btrim(title)) > 0),
  constraint recipes_servings_positive
    check (servings > 0),
  constraint recipes_active_minutes_nonnegative
    check (active_minutes >= 0),
  constraint recipes_unattended_minutes_nonnegative
    check (unattended_minutes >= 0),
  constraint recipes_rating_range
    check (rating between 1 and 5)
);

comment on table recipes is
  'A recipe in the household collection.';
comment on column recipes.source_name is
  'Where the recipe came from, for example a site or book name.';
comment on column recipes.source_url is
  'Link to the original recipe, if any.';
comment on column recipes.servings is
  'Number of servings the recipe makes. Null when unknown.';
comment on column recipes.steps is
  'Ordered instruction steps, one array element per step.';
comment on column recipes.active_minutes is
  'Hands-on time in minutes.';
comment on column recipes.unattended_minutes is
  'Time in minutes the recipe cooks, rests, or chills without attention.';
comment on column recipes.role is
  'Whether the recipe suits a prep session, a quick cook, or either.';
comment on column recipes.rating is
  'Rating from 1 to 5. Null when unrated.';
comment on column recipes.reviewed_at is
  'When a person last reviewed the recipe. Null means not yet reviewed by a person.';

create index recipes_status_idx on recipes (status);
create index recipes_role_idx on recipes (role);

create trigger recipes_set_updated_at
  before update on recipes
  for each row execute function set_updated_at();

-- ---------------------------------------------------------------------
-- recipe_ingredients
-- ---------------------------------------------------------------------

create table recipe_ingredients (
  id uuid primary key default gen_random_uuid(),
  recipe_id uuid not null references recipes (id) on delete cascade,
  position integer not null,
  section text,
  original_text text not null,
  quantity numeric,
  quantity_max numeric,
  unit text,
  canonical_ingredient_id uuid
    references canonical_ingredients (id) on delete set null,
  note text,
  needs_review boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint recipe_ingredients_recipe_position_unique
    unique (recipe_id, position),
  constraint recipe_ingredients_position_nonnegative
    check (position >= 0),
  constraint recipe_ingredients_original_text_not_empty
    check (length(btrim(original_text)) > 0),
  constraint recipe_ingredients_quantity_positive
    check (quantity > 0),
  constraint recipe_ingredients_quantity_max_gte_quantity
    check (quantity_max is null or quantity_max >= quantity)
);

comment on table recipe_ingredients is
  'One ingredient line of a recipe, with parsed fields and the original text.';
comment on column recipe_ingredients.position is
  'Zero-based order of the line within the recipe. Unique per recipe.';
comment on column recipe_ingredients.section is
  'Sub-heading the line sits under, for example "sauce". Null when the recipe has no sections.';
comment on column recipe_ingredients.original_text is
  'The ingredient line exactly as written in the source. Kept so parsing can be redone.';
comment on column recipe_ingredients.quantity is
  'Parsed amount. For a range, the low end. Null when none could be parsed.';
comment on column recipe_ingredients.quantity_max is
  'Upper end of a range such as "2-3". Null when the amount is not a range. Must be at least quantity.';
comment on column recipe_ingredients.unit is
  'Parsed unit as written or normalized, for example "cup". Null for unitless counts.';
comment on column recipe_ingredients.canonical_ingredient_id is
  'Matched canonical ingredient. Null when unmatched or when the canonical row is deleted.';
comment on column recipe_ingredients.note is
  'Preparation or other remark, for example "finely chopped".';
comment on column recipe_ingredients.needs_review is
  'True when parsing or matching was uncertain and a person should check the line.';

create index recipe_ingredients_recipe_id_idx
  on recipe_ingredients (recipe_id);
create index recipe_ingredients_canonical_ingredient_id_idx
  on recipe_ingredients (canonical_ingredient_id);
create index recipe_ingredients_needs_review_idx
  on recipe_ingredients (recipe_id) where needs_review;

create trigger recipe_ingredients_set_updated_at
  before update on recipe_ingredients
  for each row execute function set_updated_at();

-- Row-level security -------------------------------------------------------
-- Turn row-level security on for every table now, with no policies. That
-- denies all access through the public API roles until a later migration
-- adds role-based policies. The service role and the table owner still
-- have access.
alter table canonical_ingredients enable row level security;
alter table ingredient_aliases enable row level security;
alter table recipes enable row level security;
alter table recipe_ingredients enable row level security;
