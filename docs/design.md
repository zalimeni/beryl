# Design

This page is the specification for how Beryl looks and behaves. Build new screens to it. The direction is playful shapes, a warm palette, and beryl teal highlights. The tone is playful but calm.

There are no gradients, no emoji, and no decorative animation. A short colour change on press is fine, and so is the slow pulse on a loading skeleton. Both stop when the device asks for reduced motion.

Where this page and the code disagree, fix the code, or change this page on purpose.

## Where things live

| What                           | Where                                                 |
| ------------------------------ | ----------------------------------------------------- |
| Tokens (colour, type, spacing) | `apps/web/app/tokens.css`                             |
| Base styles                    | `apps/web/app/globals.css`                            |
| Shared component styles        | `apps/web/components/ui/ui.css`                       |
| Shared components              | `apps/web/components/ui/`                             |
| Navigation                     | `apps/web/components/site-header.tsx`, `main-nav.tsx` |
| Loading skeletons              | `apps/web/components/ui/skeleton.tsx`                 |
| Tab list and role rules        | `apps/web/lib/nav/tabs.ts`                            |
| Appearance cookies             | `apps/web/lib/appearance/`                            |
| Feature-only layout            | A small CSS file next to the feature                  |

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
| `--band`                          | `#cdede6`                                  | `#1b302d`                                  | Page header band                              |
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
| `--danger` / `--on-danger`        | `#b42318` / `#ffffff`                      | `#ff8a7a` / `#2b0a05`                      | Danger button, error text                     |
| `--badge-bg` / `--badge-text`     | `#b42318` / `#ffffff`                      | `#ff8a7a` / `#2b0a05`                      | The count on the tab                          |
| `--swatch-1` to `--swatch-4`      | `#ebd9b8`, `#e8c9b0`, `#d5cba6`, `#d9c2a0` | `#5a4a33`, `#5c4435`, `#4f4a32`, `#55452f` | Recipe card tiles                             |
| `--swatch-letter`                 | `#6a4a2a`                                  | `#f2e3c8`                                  | Letter on a swatch tile                       |

The shadow is `2px 2px 0` in `--shadow-color`. It is a flat offset with no blur.

Two values differ from the first design, because the first values failed contrast:

- Light `--accent` is `#0e6f67`. It was `#0f766e`. Accent text on the accent tint (the current tab) was 4.13:1. It is now 4.54:1.
- Dark `--outline` is `#5e7672`. It was `#44605b`. Control borders on the surface were 2.15:1. They are now 3.01:1, which meets the 3:1 minimum for the edge of a control.

If you change a token, run the tests. If a pair fails, change the lighter or the darker colour as little as you can, and record it here.

### Type

| Use           | Size            | Weight     |
| ------------- | --------------- | ---------- |
| Page title    | 36px (2.25rem)  | 900        |
| Section title | 24px (1.5rem)   | 900        |
| Card title    | 18px (1.125rem) | 800        |
| Body          | 16px (1rem)     | 500 to 700 |
| Small         | 13px            | 700        |
| Minimum       | 12px            | any        |

Small text covers meta lines, pills, counts, and help text. Nothing is smaller than 12px. Tab labels on a phone are 12px.

### Spacing and shape

- Spacing steps: 4, 8, 12, 16, 20, 24, and 32px (`--space-1` to `--space-7`).
- Page side padding is 16px on a phone and 32px on a wide screen.
- Content is at most 720px wide (`--content-width`), centred.
- Outlines are 1.5px solid in `--outline`. They go on cards, buttons, inputs, and the top edge of the tab bar.
- Radius: 18px for cards, 16px for buttons, 14px for inputs, and 999px for pills.
- Minimum touch target: 44px (`--tap-min`). Minimum row height: 56px (`--row-min`).

## Components

Each component is plain markup and CSS classes. None needs client JavaScript.

**Page and page header band.** Use `<Page title action eyebrow>` for the `main` of every page. It draws the aqua band with the page title and one optional primary action, with an outline along the bottom edge. Put the one most likely action in `action`, as a link styled `btn btn-primary`. Everything else goes in the body.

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

**Form field.** A `div.field` holds a `label` above its control. Inputs are 44px tall with 16px text, so phones do not zoom in. Put help text in `p.hint` and errors in `p.error`, and link them with `aria-describedby`. Use `div.field-row` for fields side by side. Use `form.form` or `form.stack` for the vertical rhythm. `.stack` is narrow (28rem). `.form` is full width.

**Definition tile.** `<Tiles>` and `<Tile label value>` show a small label over a large value. The recipe page uses them for active time and unattended time.

**Notice.** `<Notice>` is a quiet note: a hairline outline with a caution-coloured edge. Use it for things to check. Never use an alarm colour for an ordinary flag. Use `p.flag` for a single caution line.

**Disclosure.** `details.disclosure` with a `div.disclosure-body` is a panel that opens. The marker is drawn by CSS, so it looks the same everywhere.

**Back link.** `<Page back={{ href, label }}>` puts a link to the parent page above the title, in the band. It has a chevron drawn by CSS. Every page that is not a tab uses it.

**Loading skeleton.** `<PageSkeleton>` and the blocks in `components/ui/skeleton.tsx` draw a page's frame while its data loads: the real band title where it is fixed, and flat token-coloured blocks for cards, rows, and fields. Each route has a `loading.tsx` built from them. The blocks pulse slowly only when the device allows motion, and the frame carries a "Loading" status for screen readers.

**Logo slot.** `<Logo />` shows `public/logo.svg` when that file exists. Otherwise it shows the word Beryl in weight 900 and the accent colour. To change the logo, add the file. `next.config.ts` checks for it at build time. It appears on the sign-in and confirm pages and in the wide-screen top bar.

## Navigation

There are five tabs, in this order. The rules for how they are built, loaded, and kept in place are in [Navigation](navigation.md).

| Tab       | Path         | Who sees it   |
| --------- | ------------ | ------------- |
| Plan      | `/plan`      | Admin, editor |
| Recipes   | `/recipes`   | Admin, editor |
| Groceries | `/groceries` | Every member  |
| Import    | `/import`    | Admin, editor |
| More      | `/settings`  | Every member  |

- On a phone (under 720px) the tabs are a bar fixed to the bottom. It has an outline on its top edge and pads for `env(safe-area-inset-bottom)`. Each tab has a simple stroke icon over a label.
- On a wide screen the same destinations form a top bar with the logo.
- The current tab has accent text on an accent-tint pill, and `aria-current="page"`. A page inside a section, such as one recipe, marks the section tab. A press marks the tab at once, before the new page arrives, and softens it until the page is there.
- Import shows a count badge.
  The number is hidden from screen readers and replaced with words, such as "3 items". There is no badge at zero.
- A page that is not a tab has a link to its parent in the band, such as "All recipes" or "Settings", so there is a way back with no browser back button. Use the `back` prop of `<Page>`.
- Every page that has the tab bar adds bottom padding equal to the bar height, so nothing hides under it. A sticky bar on a page sits above the tab bar.
- A role that cannot open a page must not see its tab. The tab list and the page checks use the same role lists in `lib/nav/tabs.ts`. These checks only choose what to show. Row-level security enforces access.
- Import holds "Add from a link" and a "To fix" list of flagged items. The old address `/attention` redirects to `/import#to-fix`.
- Plan and Groceries are placeholder pages. They say plainly that the feature is coming.
- More opens Settings. Settings lists Members (admin), Household and Preferences (admin and editor), Appearance, and Account, and it holds Sign out. Every member can open Settings, so every role can reach Account and Sign out.
- A signed-in visitor who is not a member sees a plain header with the logo, an Account link, and Sign out.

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
- The form is a plain POST to a server action. It works without JavaScript, with a Save button that only shows then.
- With JavaScript, a choice shows on the page at once: a small client component sets `data-theme` and `data-density` on the `html` element. It then saves in the background through a second action that stays on the page, so there is no Save step. A quiet "Saved" appears in a polite live region. If the save fails, the page goes back to the last saved choice and shows the error.
- Density changes the recipe list (cards when roomy, rows when compact) and the spacing in the needs-attention list (`--list-pad`).

## Installed app

Beryl can be added to a phone's Home Screen. It then opens with no browser bars. See [Install](install.md).

- The web app manifest is `apps/web/app/manifest.ts`. Its colours are the light `--ground` and `--band` tokens, and a test checks them against `tokens.css`. `lib/brand/colors.ts` repeats those values for code that cannot read CSS.
- The icons are a neutral placeholder drawn in code: a heavy B in the accent colour with a charcoal outline on the band colour, with no mascot. They are made by `app/icon.tsx`, `app/apple-icon.tsx`, and `app/pwa-icons/`. The B is a path, so no font file is needed. When a logo is supplied, replace them. A rasterized `public/logo.svg` is a later step.
- The browser theme colour is the band colour, for the device's light and dark setting.
- The shell pads for the safe area, stops the page bouncing at its ends (`overscroll-behavior`), and uses a soft accent flash for taps.
- There is no service worker and no offline mode.

## Accessibility

These rules must hold in both themes.

- Text contrast is at least 4.5:1. Large text (24px bold and up) needs 3:1, but the tokens meet 4.5:1 everywhere. The edge of a control (the outline and the focus ring) needs 3:1.
- The contrast test lists every pair in use: text on ground, surface, and band; muted on the same; on-accent on accent; accent as link text; text on each pill; caution; danger; badge; and swatch letters. A new text-on-background pair needs a line in the test.
- Touch targets are at least 44px.
- Every interactive element shows a focus ring. It is a 2px accent outline with a 3px accent-tint halo outside it. Never remove it.
- Status is never shown by colour alone. Pills carry text. A selected choice has a heavier border as well as a tint. The current tab has a pill shape. A link is underlined.
- Use real `button`, `a`, and `label` elements. Every control has a visible label.
- Decorative things, such as icons and swatch letters, are hidden from screen readers with `aria-hidden`.
- Motion is limited to a short colour change on press and a slow pulse on loading skeletons. Both stop when the device asks for reduced motion.
- Pad for the safe area (`env(safe-area-inset-*)`) at the top and sides of anything fixed to an edge, so an installed app clears the notch and the home indicator.
- Test a new screen at 360px, 390px, and 1280px wide. There must be no sideways scroll, and nothing hidden under the tab bar.
