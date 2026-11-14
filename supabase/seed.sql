-- Generic seed data: common pantry and produce items only.
-- Nothing here is specific to any household.

insert into canonical_ingredients (name, food_group, shelf_life_class, grams_per_unit) values
  ('onion', 'vegetable', 'long_life', '{"each": 150, "cup": 160}'),
  ('garlic', 'vegetable', 'long_life', '{"clove": 3, "head": 50}'),
  ('tomato', 'vegetable', 'perishable', '{"each": 120, "cup": 180}'),
  ('carrot', 'vegetable', 'long_life', '{"each": 60, "cup": 130}'),
  ('potato', 'vegetable', 'long_life', '{"each": 170, "cup": 150}'),
  ('spinach', 'vegetable', 'perishable', '{"cup": 30}'),
  ('green onion', 'vegetable', 'perishable', '{"each": 15}'),
  ('lemon', 'fruit', 'long_life', '{"each": 60}'),
  ('banana', 'fruit', 'perishable', '{"each": 120}'),
  ('apple', 'fruit', 'long_life', '{"each": 180}'),
  ('rice', 'grain', 'staple', '{"cup": 185}'),
  ('pasta', 'grain', 'staple', '{"cup": 100}'),
  ('rolled oat', 'grain', 'staple', '{"cup": 90}'),
  ('all-purpose flour', 'grain', 'staple', '{"cup": 125}'),
  ('chicken breast', 'protein', 'perishable', '{"each": 170}'),
  ('egg', 'protein', 'perishable', '{"each": 50}'),
  ('black bean', 'legume', 'staple', '{"cup": 180}'),
  ('chickpea', 'legume', 'staple', '{"cup": 165}'),
  ('milk', 'dairy', 'perishable', '{"cup": 245}'),
  ('butter', 'dairy', 'perishable', '{"tbsp": 14, "cup": 227}'),
  ('cheddar cheese', 'dairy', 'perishable', '{"cup": 113}'),
  ('olive oil', 'fat_oil', 'staple', '{"tbsp": 13.5, "cup": 216}'),
  ('almond', 'nut_seed', 'staple', '{"cup": 143}'),
  ('salt', 'herb_spice', 'staple', '{"tsp": 6}'),
  ('cumin', 'herb_spice', 'staple', '{"tsp": 2}'),
  ('sugar', 'sweetener', 'staple', '{"tsp": 4, "cup": 200}'),
  ('soy sauce', 'condiment', 'staple', '{"tbsp": 16}');

insert into ingredient_aliases (canonical_ingredient_id, alias)
select id, alias
from (values
  ('green onion', 'scallion'),
  ('green onion', 'spring onion'),
  ('chickpea', 'garbanzo bean'),
  ('rolled oat', 'old-fashioned oat'),
  ('all-purpose flour', 'plain flour')
) as a (canonical, alias)
join canonical_ingredients c on c.name = a.canonical;
