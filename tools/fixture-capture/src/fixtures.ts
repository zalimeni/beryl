// Hand-written pages for the tests. Every word here is invented for the test.
export const RECIPE_PAGE = `<!doctype html><html><head>
<title>Zorblax Pudding Supreme | Quillon Kitchen</title>
<script type="application/ld+json" class="graph-data" data-x="1">
{"@context":"https://schema.org","@graph":[
 {"@type":"WebSite","@id":"https://quillon.example.net/#website","url":"https://quillon.example.net/","name":"Quillon Kitchen"},
 {"@type":["Recipe"],"@id":"https://quillon.example.net/zorblax/#recipe","name":"Zorblax Pudding Supreme",
  "author":{"@type":"Person","name":"Marguerite Fondue"},
  "description":"A <b>wobbly</b> pudding &amp; a story about grandmother Ottoline.",
  "image":["https://quillon.example.net/img/zorblax.jpg"],
  "datePublished":"2021-03-14T10:22:31+00:00",
  "prepTime":"PT15M","cookTime":"PT1H30M","totalTime":"PT1H45M",
  "recipeYield":["6","6 servings"],
  "recipeIngredient":["2 ½ cups glimmerflour","1 (14 oz) can frobnitz beans, drained","3 &frac12; tbsp wumbo butter"],
  "recipeInstructions":[{"@type":"HowToStep","position":1,"text":"Whisk the glimmerflour until it sings.","url":"https://quillon.example.net/zorblax/#step-1"},
   {"@type":"HowToStep","position":2,"text":"Bake in the Quillon oven.<br>Serve to Ottoline."}],
  "nutrition":{"@type":"NutritionInformation","calories":"320 calories","fatContent":"12 g"},
  "aggregateRating":{"@type":"AggregateRating","ratingValue":"4.8","reviewCount":127},
  "isAccessibleForFree":true,
  "mainEntityOfPage":{"@id":"https://quillon.example.net/zorblax/"}}
]}
</script>
<script type="application/ld+json"><!--
{"@context":"http://schema.org","@type":"BreadcrumbList","itemListElement":[]}
--></script>
</head><body><h1>Zorblax Pudding Supreme</h1><p>Marguerite's story about Quillon.</p></body></html>`;

export const NO_RECIPE_PAGE = `<html><head><script type="application/ld+json">{"@type":"WebSite","name":"Quillon"}</script></head></html>`;

export const PROSE_WORDS = [
  'Zorblax',
  'Pudding',
  'Supreme',
  'Quillon',
  'Kitchen',
  'Marguerite',
  'Fondue',
  'wobbly',
  'grandmother',
  'Ottoline',
  'glimmerflour',
  'frobnitz',
  'wumbo',
  'Whisk',
  'sings',
  'Bake',
  'oven',
  'Serve',
  'story',
  'beans',
  'butter',
  'drained',
  'quillon',
  'zorblax',
];
