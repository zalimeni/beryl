# Design

This page is the specification for how Beryl looks and behaves. Build new screens to it. The direction is playful shapes, a warm palette, and beryl teal highlights. The tone is playful but calm.

The words follow [Voice](voice.md): a warm northern English house cook, used lightly, in empty states, intros, and confirmations. Labels, errors, and security text stay plain.

There are no gradients, no emoji, and no decorative animation. A short colour change on press is fine, and so is the slow pulse on a loading skeleton. Both stop when the device asks for reduced motion.

Where this page and the code disagree, fix the code, or change this page on purpose.

## Where things live

| What                           | Where                                               |
| ------------------------------ | --------------------------------------------------- |
| Tokens (colour, type, spacing) | `apps/web/app/tokens.css`                           |
| Base styles                    | `apps/web/app/globals.css`                          |
| Shared component styles        | `apps/web/components/ui/ui.css`                     |
| Shared components              | `apps/web/components/ui/`                           |
| App bar                        | `apps/web/components/app-bar.tsx`, `app-bar.css`    |
| Navigation                     | `apps/web/components/app-shell.tsx`, `main-nav.tsx` |
| Bar action rules               | `apps/web/lib/nav/bar-actions.ts`                   |
| Bar title rules                | `apps/web/lib/nav/bar-title.ts`                     |
| Loading skeletons              | `apps/web/components/ui/skeleton.tsx`               |
| Tab list and role rules        | `apps/web/lib/nav/tabs.ts`                          |
| Appearance cookies, bar colour | `apps/web/lib/appearance/`                          |
| Feature-only layout            | A small CSS file next to the feature                |

Use a token, never a raw colour. Keep feature CSS for layout that belongs to one feature only.

## Typeface

Nunito, in weights 500, 700, 800, and 900. It is loaded with `next/font/google`, so it is downloaded at build time and served from the app. Pages make no request to Google. The fallback is `system-ui, sans-serif`.

If a build cannot reach the font service, the build fails. Fix the network. Do not remove the font.

## Tokens

Tokens are CSS custom properties on `:root`. The light theme is the default. A unit test (`lib/theme/tokens.test.ts`) reads `tokens.css` and checks contrast for every text pair in both themes.

### Colour

| Token                             | Light                                      | Dark                                       | Use                                           |
| --------------------------------- | ------------------------------------------ | ------------------------------------------ | --------------------------------------------- |
| `--ground`                        | `#fbf6ec`                                  | `#14201f`                                  | Page background                               |
| `--surface`                       | `#fffdf8`                                  | `#1d2b2a`                                  | Cards, inputs, tab bar                        |
| `--band`                          | `#cdede6`                                  | `#1b302d`                                  | App bar (the only use of the band)            |
| `--text`                          | `#1f2a2e`                                  | `#f2ede2`                                  | Body text                                     |
| `--muted`                         | `#4f5b5e`                                  | `#a9b8b4`                                  | Secondary text                                |
| `--outline`                       | `#3a4649`                                  | `#5e7672`                                  | Outlines on cards, buttons, inputs, tab bar   |
| `--hairline`                      | `#d9cfbd`                                  | `#2c3f3c`                                  | Dividers between rows                         |
| `--accent`                        | `#0e6f67`                                  | `#5fd4c4`                                  | Links, primary buttons, current tab           |
| `--on-accent`                     | `#ffffff`                                  | `#0b2622`                                  | Text on the accent                            |
| `--accent-tint`                   | `#bfe8e0`                                  | `#1f4f49`                                  | Current tab pill, focus halo, selected choice |
| `--accent-tint-text`              | `#0b4f49`                                  | `#bff0e8`                                  | Text on the accent tint, success messages     |
| `--shadow-color`                  | `#cfc4af`                                  | `#0a1211`                                  | Colour of the flat shadow                     |
| `--keep-bg` / `--keep-text`       | `#bfe8e0` / `#0b4f49`                      | `#1f4f49` / `#bff0e8`                      | Pill: Keep                                    |
| `--to-try-bg` / `--to-try-text`   | `#f6e3c4` / `#7a4a0a`                      | `#4a3a17` / `#f6dfa8`                      | Pill: To try                                  |
| `--retired-bg` / `--retired-text` | `#e9e4d8` / `#4f5b5e`                      | `#2a3533` / `#a9b8b4`                      | Pill: Retired                                 |
| `--caution`                       | `#8a4b08`                                  | `#f6c46a`                                  | Quiet flags                                   |
| `--caution-bg`                    | `#fbecd2`                                  | `#3a2d10`                                  | Tint of a flagged row (text is `--caution`)   |
| `--danger` / `--on-danger`        | `#b42318` / `#ffffff`                      | `#ff8a7a` / `#2b0a05`                      | Danger button, error text                     |
| `--badge-bg` / `--badge-text`     | `#b42318` / `#ffffff`                      | `#ff8a7a` / `#2b0a05`                      | The count on the tab                          |
| `--swatch-1` to `--swatch-4`      | `#ebd9b8`, `#e8c9b0`, `#d5cba6`, `#d9c2a0` | `#5a4a33`, `#5c4435`, `#4f4a32`, `#55452f` | Recipe card tiles                             |
| `--swatch-letter`                 | `#6a4a2a`                                  | `#f2e3c8`                                  | Letter on a swatch tile                       |

The shadow is `2px 2px 0` in `--shadow-color`. It is a flat offset with no blur.

Two values differ from the first design, because the first values failed contrast:

- Light `--accent` is `#0e6f67`. It was `#0f766e`. Accent text on the accent tint (the current tab) was 4.13:1. It is now 4.54:1.
- Dark `--outline` is `#5e7672`. It was `#44605b`. Control borders on the surface were 2.15:1. They are now 3.01:1, which meets the 3:1 minimum for the edge of a control.

The app bar added no token change to the colours. Its pairs were already in the test, and the test now also checks the bar button's hover fill. It adds two layout tokens: `--app-bar-height`, and `--app-bar-offset`, which is how far the sticky bar reaches down the screen. The page title in the bar is `--text` on `--band`, a pair that was already in the test. The placeholder logo mark uses the accent and the outline on a `--surface` tile, which are also in the test. The bar's bottom edge is a divider and not a control, so it is not held to 3:1. In the dark theme it is 2.86:1, as the old band's edge was.

If you change a token, run the tests. If a pair fails, change the lighter or the darker colour as little as you can, and record it here.

### Type

| Use           | Size                                                 | Weight     |
| ------------- | ---------------------------------------------------- | ---------- |
| Page title    | 28px (1.75rem) on a phone, 36px (2.25rem) from 720px | 900        |
| Bar title     | 24px (1.5rem)                                        | 900        |
| Section title | 24px (1.5rem)                                        | 900        |
| Card title    | 18px (1.125rem)                                      | 800        |
| Body          | 16px (1rem)                                          | 500 to 700 |
| Cook focus    | 20px (1.25rem), `--text-cook`                        | 500 to 700 |
| Small         | 13px                                                 | 700        |
| Minimum       | 12px                                                 | any        |

The page title is smaller on a phone, so a long recipe name takes about three lines and not five. Small text covers meta lines, pills, counts, and help text. Nothing is smaller than 12px. Tab labels on a phone are 12px.

### Spacing and shape

- Spacing steps: 4, 8, 12, 16, 20, 24, and 32px (`--space-1` to `--space-7`).
- Page side padding is 16px on a phone and 32px on a wide screen.
- Content is at most 720px wide (`--content-width`), centred.
- Outlines are 1.5px solid in `--outline`. They go on cards, buttons, inputs, and the top edge of the tab bar.
- Radius: 18px for cards, 16px for buttons, 14px for inputs, and 999px for pills.
- Minimum touch target: 44px (`--tap-min`). Minimum row height: 56px (`--row-min`).
- The app bar is at least 56px tall (`--app-bar-height`), plus the safe area at the top. It stays at the top while the page scrolls.
- Vertical rhythm: a section title has 32px above it and 12px below. A card title has 20px above and 8px below. Fields in a form are 20px apart. A label is 8px above its control, and help text is 4px below it. The last element in a card, a notice, or a disclosure adds no margin, so the padding is even on all sides.

## Components

Each component is plain markup and CSS classes. None needs client JavaScript.

**App bar.** The aqua band is used for one thing only: the app bar. It is the same on every signed-in page and at every width. From left to right it holds:

1. The logo mark, always at the left. It links to the home page. Its accessible name is "Beryl, home".
2. The page title. See "Bar title" below.
3. On a wide screen, the navigation links.
4. The current page's one primary action, such as "Add recipe" or "Edit", at the far right. A page with no primary action leaves the right side empty. A page may also show one secondary action, as an icon button just before the primary one (see "Bar button").

The signed-in bar does not show the name Beryl as text beside the mark. Nothing else lives in the bar: no back link, no third action, and no account or settings icon (those are under More). The bar's content is at most 72rem wide, centred. The bar pads for `env(safe-area-inset-top)` and has an outline along its bottom edge. The sign-in, confirm, and no-access pages use the bar with the mark and the name "Beryl" as text, because they have no page title worth showing there. They keep their own `h1` in the page.

**Sticky bar.** The bar is `position: sticky` at the top, on a phone and on a wide screen, so it stays while the page scrolls. Its band is opaque. Its layer (`z-index: 10`) is above the page and its sticky form buttons (1), and below the tab bar (20). A modal dialog opened with `showModal()` sits in the top layer, above all of these. The root `scroll-padding-top` is `--app-bar-offset` plus 8px, so a link to an anchor, such as `#to-fix`, and keyboard focus stop below the bar and not under it.

**Sheet.** `components/ui/sheet.tsx` is a modal `<dialog>` opened with `showModal()`: a bottom sheet on a phone (full width, rounded top corners, safe-area padding) and a centred dialog from 40rem. Focus stays inside, Escape and a press on the backdrop close it, and its content is only drawn while it is open, so each opening starts fresh. The Fix line sheet is the first user (see [Needs attention](needs-attention.md#fix-line)). The grocery basket confirmation is another (see [Grocery sync](grocery-sync.md#the-basket)): the title is "Groceries basket", then a check mark and one plain line, then an optional second line in the house voice, then the actions as full-width buttons.

**Bar title.** Each page declares its bar title in `lib/nav/bar-title.ts`, in one list like the action list. The title is one line. A long title is cut with an ellipsis, and it never pushes the action off the screen. There are two kinds:

- A fixed title (Recipes, Plan, Groceries, Import, Settings, Members, Household, Preferences, Appearance, Account, Add recipe, Edit recipe, Add a meal) is the page's `h1`. The `h1` is in the bar, and the page content does not repeat it. The page passes no `title` to `<Page>`.
- A title that comes from data (one recipe) shows its section name, "Recipe", in the bar as plain text that is not a heading. The page keeps the full recipe title as its `h1` in the content, so `<Page title={recipe.title}>`.

Every page has exactly one `h1`. When a recipe is missing, the not-found page brings its own `h1`, so the bar shows "Edit recipe" as plain text there and not as a heading. A test lists every page and its title, and checks where each `h1` lives. A new page must be added to it.

**How a page declares its title and action.** The bar is in the group layout, and a title or an action comes from a page, so each is a parallel route. The layout has an `@title` slot and an `@action` slot (`app/(app)/@title/` and `app/(app)/@action/`). Each has a catch-all page for every path below the root, a page for the root, a `default.tsx`, and a `loading.tsx`. The page asks `lib/nav/bar-title.ts` or `lib/nav/bar-actions.ts` for the current path, and draws the title or the action, or nothing. To give a page an action, add one line to `BAR_ACTIONS` with the page's path, the roles that see it, a label, and where it goes. The line may carry one `secondary` action, with its own roles, label, address, and icon. Use the same roles as the page it leads to. A role that cannot use the action does not see it. A recipe action shows only when the recipe exists and the viewer can see it, so a missing recipe has no Edit. The slot reuses the cached recipe lookup of the page, so it adds no query. The action slot's `loading.tsx` draws nothing. The title slot's `loading.tsx` reads the path and draws the new page's title at once, so the last page's title and action never stay in the bar while a new page loads. A test lists every page and the action each role sees, and fails when a page is missing from the list.

**Bar button.** The action is a link styled `btn btn-primary btn-bar`. `btn-bar` is the compact size: less padding and 15px text. It is still 44px tall, so the touch target is kept.

**Sub tabs.** A page with two or three sibling views under one tab uses a segmented control at the top of the page content, below the bar: `<RecipeTabs>` (`app/(app)/recipes/recipe-tabs.tsx`), a `nav` with the label "Recipe sections" holding a list of links. Each tab has its own address, so the back button and links work, and the current one has `aria-current="page"`. The pills are 44px high and share the width. The current pill is accent text on the accent tint with a 2px outline, so colour is not the only cue. A tab may carry the count badge in `--badge-bg`, with hidden words such as ", 3 items". It shows nothing at zero. The Recipes page has two: "Recipes" and "To fix".

**Secondary bar action.** A page may show one secondary action beside its primary one. It is for a shortcut to a page that has its own way in. The recipe list uses it for "Import from web", which leads to the Import page. It is a link styled `btn btn-secondary btn-bar btn-bar-secondary`: a 44px square with a stroke icon, placed before the primary action, so the primary action stays at the far right. It is an icon button at every width, because the bar has no room for a second label beside the links. Its label is in the markup, hidden from sight, so it is the link's accessible name, and it is also the tooltip. The icon is decorative. `components/bar-actions.tsx` draws both actions. Use a secondary action sparingly: at 360px the bar holds the mark, a short title, the icon button, and the primary button, and no more.

**Feedback button.** `components/feedback-button.tsx` is a fixed button at the bottom right of every signed-in page, for members. It is a round icon button on a phone, above the tab bar and its safe area so it covers no tab or badge, and a pill with the words "Send feedback" from 45rem. The page keeps extra bottom padding for it. On pages that pin their own bar of actions at the bottom (the recipe editor, the recipe list's select mode, the groceries Send) it floats above that bar, by the body's `--feedback-lift`, and is never hidden. It opens a Sheet. See [Feedback](feedback.md).

**Page and page heading.** Use `<Page back title>` for the `main` of every page. It starts on the ground colour with the back link, if the page has one, as its first element. It draws an `h1` only when you pass `title`, in the page title size. Pass `title` only for a title that comes from data, such as a recipe's name, and for the pages outside the shell. A fixed title is the `h1` in the bar, and a second `h1` would break the rule of one per page. A secondary action goes in the page content, near the thing it acts on. The page's primary action goes in the bar.

**Card.** `<Card>` is a surface with an outline, a radius, and the flat shadow. Use `flush` for a card that holds list rows. Use `as="li"` inside a list.

**Recipe list card (roomy).** `<ListCard>` shows a 64px swatch tile with the first letter of the title, then the title, a meta line, pills, and an optional quiet note. The letter is decorative and hidden from screen readers. The tile colour comes from the title, so it is stable. The whole card is one link.

**List row (compact).** `<ListRow>` is one row: a title, a one-line summary, and a trailing element such as a status pill. It is at least 56px tall and rows are separated by hairlines. Put rows in `<Card flush><ul className="row-list">`. The whole row is one link. Use `chevron` for a row that opens another page.

**Button.** Use the classes on a `button` or a link:

- `btn btn-primary`: accent fill, on-accent text. The main action of a form or page.
- `btn btn-secondary`: surface fill, text colour. Any other action. A bare `button` looks like this too.
- `btn btn-dashed`: dashed outline. For an empty slot, such as "Add a meal".
- `btn btn-danger`: for delete and remove. Pair it with a confirmation.
- `btn btn-link`: looks like a link, keeps the 44px target.

All buttons are at least 44px tall, weight 800. Use a real `button` for an action and a real `a` for a link.

**Pill.** `<Pill tone>`, `<StatusPill status>`, and `<RolePill role>`. Tones are `keep`, `to-try`, `retired`, and `plain`. A pill always carries text, so status is never shown by colour alone.

**Form field.** A `div.field` holds a `label` above its control. Inputs are 44px tall with 16px text, so phones do not zoom in. Every control is drawn from the tokens, so none shows a browser default. A `select` has its own arrow in the text colour. A checkbox and a radio are 24px, with the control outline, and an accent fill with a tick or a dot when checked. In forced-colours mode the system draws them. A file field shows the browser's button as a small outlined button. A `label.check` wraps a checkbox or radio with its text. A long label wraps beside the box. A text field in a `.inline` form shares the line with its button. Put help text in `p.hint` and errors in `p.error`, and link them with `aria-describedby`. Use `div.field-row` for fields side by side. Use `form.form` or `form.stack` for the vertical rhythm. `.stack` is narrow (28rem). `.form` is full width.

**Sticky action bar.** `.sticky-actions` (in `components/ui/ui.css`) is a pair of equal buttons pinned just above the tab bar, for a page's main actions. The recipe page uses it for Add to groceries and Cooked today (`RecipeActionBar`). Put it last in the page body. It is `position: sticky` with `bottom` at the tab bar height plus the safe area (0 from 45rem, where there is no tab bar), so it floats at the bottom while the page scrolls and rests in the flow at the end, under the last content. It has a hairline top edge and the ground colour, so nothing shows through. Its buttons are 44px tall and share the width (one button takes it all). A message or a prompt that opens with an action is a child of the bar with `grid-column: 1 / -1`, and shows above the buttons. The bar scrolls inside itself past 60% of the screen height. The feedback button floats above it (`--feedback-lift`, 4.5rem) and floats higher (21rem) while a "Leftovers?" prompt is open in it, so it never covers the prompt. The page's bottom padding is just the tab bar, because the bar sits where the padding would be.

**Empty state.** A list with nothing in it shows `.empty`: a dashed hairline panel with one centred line of muted text and, where there is one, the action that fills the list, as a `btn btn-dashed`. The recipe list and the "To fix" list use it.

**Definition tile.** `<Tiles>` and `<Tile label value>` show a small label over a large value. The recipe page uses them for active time and unattended time.

**Notice.** `<Notice>` is a quiet note: a hairline outline with a caution-coloured edge. Use it for things to check. Never use an alarm colour for an ordinary flag. Use `p.flag` for a single caution line. A flagged ingredient line on the recipe page is a row tinted `--caution-bg` with the reason in `--caution` text, a bar on its left edge, and a Fix button (see [Recipes](recipes.md#the-edit-icon-and-the-flag)).

**Disclosure.** `details.disclosure` with a `div.disclosure-body` is a panel that opens. The marker is drawn by CSS, so it looks the same everywhere.

**Back link.** `<Page back={{ href, label }}>` puts a link to the parent page first in the page content, on the ground colour, below the bar. It has a chevron drawn by CSS. Every page that is not a tab uses it.

**Not-found page.** A missing page or a missing recipe (`notFound()` from the recipe pages) shows one designed page: `app/(app)/not-found.tsx` inside the app, and `app/not-found.tsx` at the root, for an address outside the app, such as one a signed-out visitor reaches. Both use `components/not-found-content.tsx`. The page is a `<Page>` with its own `h1`, a short line, and two links: **Recipes** (primary) and **Home** (secondary). An unknown address has no title in the bar (`lib/nav/bar-title.ts` has no rule for it), and a missing recipe shows its section name as plain text, so the page's heading is the only `h1`. The root page draws the bar with the mark and the name, like the sign-in page, and the badge above the heading. The two sentences speak in the house voice, a warm cook from the north of England, used lightly. The link labels stay plain. A test (`components/not-found-content.test.tsx`) checks the single `h1` and the links.

**Loading skeleton.** `<PageSkeleton>` and the blocks in `components/ui/skeleton.tsx` draw a page's frame while its data loads: a placeholder for the back link and for a title that comes from data (`titlePlaceholder`), and flat token-coloured blocks for cards, rows, and fields. A fixed title is in the bar, so the frame has no heading for it and no duplicate placeholder. The frame never includes the app bar, which stays in place. The bar draws the new page's fixed title from the path, and its action slot is empty while the page loads. Each route has a `loading.tsx` built from them. A frame should have the shape of the page it stands for, so nothing jumps when the data arrives: the recipe list uses `<SkeletonFilters>` for the search card and keeps a place for the Select button. The blocks pulse slowly only when the device allows motion, and the frame carries a "Loading" status for screen readers.

**Logo mark.** `<LogoMark />` is a small picture with no name beside it. It is at the left of the app bar, and it is the picture for every small use (under about 64px). It is `public/logo-mark.svg` or `logo-mark.png`, SVG first. With neither, it falls back to the full badge `logo.svg` or `logo.png`. With none of the four, it is a placeholder: the heavy B of the install icons on a small surface tile with an outline, drawn inline as SVG with the colour tokens so it follows the theme. It is not a text wordmark. The mark has no alt text, because it sits in a link that carries the name "Beryl, home". `next.config.ts` checks for the files at build time, through `lib/brand/logo-file.ts`.

**Logo badge.** `<LogoBadge />` is the rolling-pin badge, centred: 160px square at the top of the sign-in, confirm, and consent pages, and 96px on the About page. It is above the heading, inside the page heading block, and it has an empty alt, because the page already names the app. It is `public/logo.svg` or `logo.png`, else the mark. With no image it draws nothing, because the bar already shows the placeholder. Do not use the badge under about 64px: its fine detail is lost.

**Logo bust.** `<LogoBust />` is the "empty counter" cook, head and shoulders. It is the picture to use when no pose fits. It is 128px on a page and 120px above the text of an empty panel. It is the picture for an empty panel that has no pose of its own: a recipe search or filter with no match, and the empty Devices list. It is `public/logo-bust.svg` or `logo-bust.png`, else the badge, else the mark. It has an empty alt. See "Logo and the cook" for where it goes and where it does not.

**Cook poses.** `<CookPicture pose="worried" />` is the cook in one of six poses. It has the same sizes, the same empty alt, and the same classes as `<LogoBust />`, so the dark-theme disc applies. Each pose is `public/cook-<pose>.svg` or `.png`. With no file for a pose, it shows the bust. `next.config.ts` finds the files at build time (`cookSources` in `lib/brand/logo-file.ts`) and passes them in `NEXT_PUBLIC_COOK_SRCS`.

**About page.** `/settings/about` is a row on the More page. It shows the badge at 96px, the name "Beryl", and the version. It has no prose and no credit line. The version is the first 7 characters of `VERCEL_GIT_COMMIT_SHA`, read by `apps/web/lib/brand/version.ts`.

### Logo and the cook

The owner's art is only cropped, scaled, and recoloured. It is never redrawn. The sources and spares are in `docs/design-assets/`.

| Picture                           | File served          | Where it goes                                                           |
| --------------------------------- | -------------------- | ----------------------------------------------------------------------- |
| Badge (cook with the rolling pin) | `logo.png`           | Sign-in and confirm pages, and the About page (small)                   |
| Badge on cream                    | `logo-icon.png`      | The Home Screen and install icons, the maskable one too                 |
| Circle mark (cook, wide, no pin)  | `logo-mark.png`      | The app bar, the browser tab icons, and anything under about 48px       |
| "Empty counter" bust              | `logo-bust.png`      | An empty panel with no pose of its own (see below)                      |
| Cook pose: `notepad`              | `cook-notepad.png`   | The empty week on Plan, and the Plan and Add recipe intros              |
| Cook pose: `worried`              | `cook-worried.png`   | Error pages, import failures, not found, and no access                  |
| Cook pose: `thumbs-up`            | `cook-thumbs-up.png` | A clean import summary, and the empty grocery list                      |
| Cook pose: `book`                 | `cook-book.png`      | The empty recipe list, the empty add-a-meal list, and the Recipes intro |
| Cook pose: `sheet`                | `cook-sheet.png`     | The Import intro, and the shared recipe page (`/s/[token]`)             |
| Cook pose: `welcome`              | `cook-welcome.png`   | The first-admin claim on the no-access page                             |

- **Where the cook goes.** The top app bar holds only the circle mark. A cook picture may sit in the intro of Import, Recipes, Plan, and Add recipe, at 72px (`<PageIntro>` in `components/page-intro.tsx`: the picture left of one muted line, centred, 12px gap, 16px above the first section). Poses otherwise go only in empty, error, and success panels. The empty grocery list shows the `thumbs-up` pose in an empty panel (120px). A list with items has no picture, and Groceries has no intro picture. Never put one in a page header or the app bar. The pose says how she feels. Use the bust in an empty panel that has no pose of its own.
- **One picture a view.** A page view shows at most one cook picture, and a panel picture wins over the intro picture. Only the picture hides. The intro text stays. Where the page knows the state on the server, it does not draw the picture: Plan hides it when the week is empty (the `notepad` panel shows). Where the state shows later, CSS (`:has()` in `components/app-bar.css`, with `.cook-alert`, `.cook-result`, and the intro picture's class `page-intro-cook`) hides it: on Recipes, when the list is empty (`book` panel) or a search finds nothing (bust); on Import, while a failed import or a finished import shows a picture. On Import the intro `sheet` shows otherwise. A failed import also beats a finished one for the `thumbs-up`. The empty "To fix" list has no picture. The two import summaries and the URL error are in a `cook-row`: the picture (72px) beside the text. A loading skeleton has no cook.
- **Where the bust goes.** In an empty panel (`.empty`) with a line of text: a recipe search or filter that finds no match (on Recipes and on the add-a-meal page; a truly empty recipe list keeps the `book` pose), and the empty Devices list. The Members list is never empty, because it always holds the signed-in admin. The preferences and notes lists are lines under a heading, not panels, so they have no picture. The text beside the bust stays in the voice, except where `voice.md` says it stays plain (the Devices line is plain).
- **Pose rules.** `worried` replaces the bust on error, not-found, and no-access pages and beside a failed import. It is beside plain error text: the text stays plain. A cancelled import has no picture. A toast has no cook. The global error page shows the same worried picture as the app error page, through `ErrorContent`. It is a plain `img` from `public/`, so it needs no layout.
- **Sizes.** The badge is 160px on the sign-in pages and 96px on About, alone. The bust and the poses are 120 to 160px: 120px in an empty panel, so the action stays above the fold at 390 by 844, and 128px on a page. In a result panel or beside a URL error they are 72px. The mark is 32px tall in the bar.
- **Dark theme.** The bust's and the poses' navy outline fades into the dark ground, so in the dark theme only a soft cream disc (`#fbf6ec`, the light ground) sits behind it. It is CSS on `.logo-bust` in `components/app-bar.css`, not a second image. Both dark forms (device setting and hand-picked) carry the rule.
- **Palette mapping.** The bust is recoloured to the app's palette: the outline to the badge's navy (the badge's `#1f3443` ring family; `#223545` is the ring colour of the marks), the hair and dress to a fixed hue in the greens, and the cap and apron left white. A last step matches the skin to the badge: mean face skin `#f1b79b`. `docs/design-assets/bust.py` and `marks.py` show how; the skin match was a final step from a script that is not kept here.
- **Recolour of the poses.** `docs/design-assets/poses.py` crops the six drawings of `cook-poses-source.jpg`, all at one scale, keeping her counter line. It makes the background transparent by flood fill from the sheet edge (and one named gap, the white between the raised arm and the head in `worried`). Then it recolours each region to the bust's measured mean colour: outline, hair, dress, skin, pencil, white, and the blue-grey shade of the cap and apron. A region is found by hue, saturation, and value (the hair and the dress by the piece they belong to). The change is a shift in CIE Lab, weighted by a soft mask, so the shading stays. It is not a flat fill. The pencil matches the bust's pencil. The script prints the before and after mean of each region and the distance (delta E, CIE76) from the bust. After the shift every region is within 1.5 of the bust, from 6 before. The art is not redrawn.
- **Install icons.** The icon is the badge on the cream ground, zoomed in so the cook and pin span about 84 percent of the width (`docs/design-assets/icon.py`). The maskable icon shows the same file shrunk by `ICON_ZOOM` in `lib/brand/icons.ts`, so its picture stays inside the safe zone (a circle of 40 percent radius). The tab icons keep the circle mark, because the badge does not read at 16px.

### Logo files

To change the logo, add files to `apps/web/public/`. No code change is needed.

| File                        | Size and shape                                                                                                                                 | Used for                                                                       |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `logo-mark.svg` or `.png`   | Square. A PNG is at least 256px. Transparent outside the picture. Readable at 24px                                                             | The app bar, the browser tab icons, and every install icon                     |
| `logo.svg` or `.png`        | Square. A PNG is at least 512px. Transparent background                                                                                        | The sign-in, confirm, consent, and About pages. The mark when there is no mark |
| `logo-bust.svg` or `.png`   | Square. A PNG is at least 512px. Transparent background                                                                                        | The not-found and no-access pages, empty states, and invitations               |
| `cook-<pose>.svg` or `.png` | Square. A PNG is at least 512px. Transparent background. One file for each pose: `notepad`, `worried`, `thumbs-up`, `book`, `sheet`, `welcome` | `<CookPicture>`. A pose with no file shows the bust                            |
| `logo-icon.svg` or `.png`   | Square. 512px or more. On the cream ground, no transparency, art about 84 percent of the width                                                 | The Home Screen and install icons. Without it the mark is used                 |

- If both an SVG and a PNG exist for a name, the SVG is used.
- The mark should be simple and fill its square, such as a head in a circle, so it reads at 24px. A picture with parts that stick out past the edge (such as a rolling pin) belongs in the full badge, not the mark.
- `logo-bust.png` is the owner's head-and-shoulders drawing (`docs/design-assets/logo-bust-source.jpg`), cropped to a square, recoloured to the palette, resized to 512px, and made transparent outside the outline (see "Logo and the cook"). The small mark stays the head in a circle, because the bust does not read at 24px.
- The six `cook-<pose>.png` files come from `docs/design-assets/cook-poses-source.jpg`, by `docs/design-assets/poses.py` (see "Logo and the cook"). Each pose falls back on its own: a missing file shows the bust, and with no bust, nothing.
- Any one file is enough. With only `logo.*`, the small uses show the full badge. With only `logo-mark.*`, the sign-in pages show the mark.
- A PNG is used at the size it has. A 256px mark is enlarged for the 512px install icon and looks soft there. For sharp large icons, supply an SVG, or a mark PNG of 512px or more.

The install and tab icons are built at build time, in `app/pwa-icons/[file]/route.tsx`, using `sharp`. They are static files and nothing is drawn per request. The sizing rules are pure code in `lib/brand/icons.ts`, with tests. With no logo file, the same files are the placeholder B.

| Icon                                   | Built as                                                                        |
| -------------------------------------- | ------------------------------------------------------------------------------- |
| `favicon-16.png`, `-32.png`, `-48.png` | The circle mark alone, transparent                                              |
| `icon-192.png`, `icon-512.png` (any)   | `logo-icon.png` filling the icon (the mark on cream when there is no icon file) |
| `icon-maskable-512.png` (maskable)     | `logo-icon.png` shrunk by `ICON_ZOOM`, to keep its picture inside the safe zone |
| `apple-touch-icon.png` (180px)         | `logo-icon.png` filling the icon, with no transparent pixel                     |

The maskable icon keeps the picture inside the safe zone (`logo-icon.png` is shrunk by `ICON_ZOOM`; the mark fallback is scaled to 80 percent), a circle with a radius of 40 percent of the width, because a phone may crop it to a circle or a rounded square. The Apple icon has no transparency, because iOS fills transparent pixels with black. A phone keeps the icon it was given when the app was added, so after the logo changes, remove the Home Screen app and add it again (see [Install](install.md)).

## Navigation

There are four tabs, in this order. The rules for how they are built, loaded, and kept in place are in [Navigation](navigation.md).

| Tab       | Path         | Who sees it   |
| --------- | ------------ | ------------- |
| Plan      | `/plan`      | Admin, editor |
| Recipes   | `/recipes`   | Admin, editor |
| Groceries | `/groceries` | Every member  |
| More      | `/settings`  | Every member  |

- On a phone (under 720px) the tabs are a bar fixed to the bottom. It has an outline on its top edge and pads for `env(safe-area-inset-bottom)`. Each tab has a simple stroke icon over a label.
- On a wide screen the same destinations sit in the app bar, after the logo mark and the page title, and before the action. From 720px to 1152px the bar is short of room, so the links show their labels with no icons, and the bar keeps the phone's 16px side padding. From 1152px (72rem) the icons show too.
- The current tab has accent text on an accent-tint pill, and `aria-current="page"`. In the wide app bar the pill is a surface colour with an outline, because the accent tint is almost the same as the band. A page inside a section, such as one recipe, marks the section tab. A press marks the tab at once, before the new page arrives, and softens it until the page is there.
- Recipes shows a count badge (the open To fix count). Groceries shows one too: the recipes in the grocery basket (#390).
  The number is hidden from screen readers and replaced with words, such as "3 items". There is no badge at zero.
- A page that is not a tab has a link to its parent first in its content, such as "All recipes" or "Settings", so there is a way back with no browser back button. Use the `back` prop of `<Page>`. The link is in the page, not in the bar. It stays in the page when the title moves to the bar.
- Every page that has the tab bar adds bottom padding equal to the bar height, so nothing hides under it. A sticky bar inside a page sits above the tab bar.
- A role that cannot open a page must not see its tab. The tab list and the page checks use the same role lists in `lib/nav/tabs.ts`. These checks only choose what to show. Row-level security enforces access.
- Import has no tab. It is in Recipes: the recipe list's app bar has an "Import from web" button that opens `/import` (a page with a back link to Recipes, marking the Recipes tab). It holds "Add from a link" and the file imports. The "To fix" list of flagged items is a sub tab of Recipes (see "Sub tabs" below). The old address `/attention` redirects to `/recipes/to-fix`.
- Groceries has two sub tabs, List (`/groceries`) and Pantry (`/groceries/pantry`), drawn by `groceries/grocery-tabs.tsx` in the Groceries layout with the same pills as the Recipes sub tabs. They show only on those two pages.
- Plan and Groceries are placeholder pages. They say plainly that the feature is coming.
- More opens Settings. Settings lists Members (admin), Household and Preferences (admin and editor), Appearance, and Account, and it holds Sign out. Every member can open Settings, so every role can reach Account and Sign out.
- A signed-in visitor who is not a member sees the app bar with no links. The no-access page and the Account page carry the Account link and Sign out in their content.

### Cook focus

On a recipe in focus mode (#33, see [Recipes](recipes.md#cooking-in-focus-mode)), the body has the class `cook-focus`. CSS hides the app bar, the tab bar, the feedback button, and the page's links, and shows a slim strip: the title (the `h1`) and a Done button. The ingredients and steps use `--text-cook`. The strip is sticky at the top and pads for the top safe area.

## Appearance settings

Open them at `/settings/appearance`. They are stored per device, in cookies. They are not household data, so they are not in the database.

| Setting      | Choices                    | Default       | Cookie          |
| ------------ | -------------------------- | ------------- | --------------- |
| Theme        | Follow device, Light, Dark | Follow device | `beryl-theme`   |
| List density | Roomy, Compact             | Roomy         | `beryl-density` |

- Values are `system`, `light`, `dark`, `roomy`, and `compact`.
- Both cookies last one year, use `SameSite=Lax`, apply to the whole site (`/`), and are not `httpOnly`. They are marked `Secure` in production.
- The server reads the cookies and sets `data-theme` and `data-density` on the `html` element, so the first paint is right and nothing flashes.
- The server checks every value. An unknown value becomes the default.
- Follow device uses `prefers-color-scheme` in CSS. Light and Dark set the theme by hand.
- The colour of the browser bar and the phone's status bar follows the saved theme. The root layout's `generateViewport` reads the cookie and writes the `theme-color` tags from `lib/appearance/theme-color.ts`. A saved Light or Dark gives one tag with that theme's band colour, so the bar matches the page even when the device is set the other way. Follow device gives two tags, one for each of the device's colour schemes.
- The form is a plain POST to a server action. It works without JavaScript, with a Save button that only shows then.
- With JavaScript, a choice shows on the page at once: a small client component sets `data-theme` and `data-density` on the `html` element and updates the `theme-color` tags, so the bar changes too. It then saves in the background through a second action that stays on the page, so there is no Save step. A quiet "Saved" appears in a polite live region. If the save fails, the page, including the bar colour, goes back to the last saved choice and shows the error.
- Density changes the recipe list (cards when roomy, rows when compact) and the spacing in the needs-attention list (`--list-pad`).

## Installed app

Beryl can be added to a phone's Home Screen. It then opens with no browser bars. See [Install](install.md).

- The web app manifest is `apps/web/app/manifest.ts`. Its colours are the light `--ground` and `--band` tokens, and a test checks them against `tokens.css`. `lib/brand/colors.ts` repeats those values for code that cannot read CSS.
- The icons are built from the logo mark at build time (see "Logo files"), by `app/pwa-icons/`. The page head links them: the tab icons and the Apple touch icon come from `metadata.icons` in the root layout. With no logo file they are a neutral placeholder drawn in code: a heavy B in the accent colour with a charcoal outline on the band colour. The B is a path, so no font file is needed.
- The browser theme colour is the band colour of the active theme, and it follows the saved Appearance theme (see "Appearance settings"). The manifest's own `theme_color` is the light band, because a manifest is the same for every device.
- The shell pads for the safe area, stops the page bouncing at its ends (`overscroll-behavior`), and uses a soft accent flash for taps.
- There is no service worker and no offline mode.

## Accessibility

These rules must hold in both themes.

- Text contrast is at least 4.5:1. Large text (24px bold and up) needs 3:1, but the tokens meet 4.5:1 everywhere. The edge of a control (the outline and the focus ring) needs 3:1.
- The contrast test lists every pair in use: text on ground, surface, and band (the page title in the bar is text on the band); muted on the same; on-accent on accent and on its hover fill; accent as link text, including on the band (the name on the sign-in pages) and on the surface (the current link in the bar); the accent edge of the bar button against the band; text on each pill; caution; danger; badge; and swatch letters. A new text-on-background pair needs a line in the test.
- Touch targets are at least 44px.
- Every interactive element shows a focus ring. It is a 2px accent outline with a 3px accent-tint halo outside it. Never remove it.
- Status is never shown by colour alone. Pills carry text. A selected choice has a heavier border as well as a tint. The current tab has a pill shape. A link is underlined.
- Use real `button`, `a`, and `label` elements. Every control has a visible label.
- Decorative things, such as icons and swatch letters, are hidden from screen readers with `aria-hidden`.
- Motion is limited to a short colour change on press and a slow pulse on loading skeletons. Both stop when the device asks for reduced motion.
- Pad for the safe area (`env(safe-area-inset-*)`) at the top and sides of anything fixed or sticky to an edge, so an installed app clears the notch and the home indicator.
- Test a new screen at 360px, 390px, and 1280px wide. There must be no sideways scroll, and nothing hidden under the tab bar.
