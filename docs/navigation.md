# Navigation

This page sets the rules for how pages load and how the app moves between them. The goal is that a tap on a tab shows the new page frame at once, and never feels like a full refresh. For what the tabs look like, see [Design](design.md).

Issues: #82, #94, #98, #99, #533.

## The rules

1. **The shell lives in the group layout.** Every signed-in page is in the `app/(app)/` route group. Its `layout.tsx` draws the app bar and tab bar once. They stay in place when pages change. A page draws only its own body, and never draws the bar. The bar is the only aqua band. It holds the logo mark at the left, the page title, and the page's one primary action at the right, with at most one secondary action before it (see "The app bar"). Sign-in, confirm, callback, and no-access sit outside the group, because they have no tabs. The sign-in, confirm, and no-access pages draw the same bar themselves, with the mark and the name "Beryl" as text, and no title.
2. **Every route has a loading state.** Each section has a `loading.tsx` built from `components/ui/skeleton.tsx`. It draws the page frame (a back link placeholder where the page has one, and plain blocks for cards, rows, or fields), so a tap shows the destination at once. A fixed page title is in the app bar, so the frame has no heading for it. A title that comes from data, such as a recipe's name, has a placeholder. The app bar is not part of the frame, because it persists in the layout. A new route needs one. A loading file must read no cookies, so Next can prefetch it.
3. **One auth lookup per request.** Call `getViewer()`, or `requireRole()` and its relatives, from `lib/auth/session.ts`. They are cached for the request, so the layout and the page share one token check and one member query. Do not call `supabase.auth.getClaims()` or read the `members` table again. For a claim such as the email, use `getSessionClaims()`.
4. **Fetch in parallel.** Start independent queries together with `Promise.all`. The role check is a convenience, and it does not have to finish before the queries start. A redirect drops their results. Row-level security still guards every query.
5. **Secondary data streams.** Anything slow that is not the point of the page goes behind `Suspense` with a quiet fallback. The count on the Recipes tab, the count on the To fix sub tab, and the "To fix" list, work this way. They never block the page frame.
6. **The layout does not re-render on a tab change.** Only the page does. So data that lives in the layout, such as the Import count, goes stale after an action unless the action calls `revalidatePath('/', 'layout')`. Actions that change flagged lines or items (save or delete a recipe, a failed import, fixing a line) do this.

## Coming back to a tab

A page seen in the last three minutes is drawn again from the browser's client cache, with no request and no loading frame (#533). The time is `CLIENT_CACHE_SECONDS` in `lib/nav/cache.ts`, set as `experimental.staleTimes.dynamic` in `next.config.ts`. A first visit, and a visit after that time, shows the loading frame as before.

- **A change in the app clears the whole cache.** Any `revalidatePath` or cookie change in a server action does this. So every server action that changes data a page shows must call `revalidatePath`, even when the changed data is on another page. Sign-in and sign-out change cookies, so they clear it too.
- **A change made elsewhere** (another member, a phone, the connector) can stay unseen for up to three minutes while the app stays open. Coming back to the app clears the cache at once.
- **Form pages are never reused.** A form page could reopen with old values, and a save would write them over a newer change. Each one exports `unstable_dynamicStaleTime = 0`: the recipe editor, Import, To fix, the grocery review, and every page under Settings except the list. Add it to a new form page, and add the page to `lib/nav/form-pages.test.ts`. The export is not in the Next docs. It is a per-page setting in the installed Next that wins over `staleTimes.dynamic`, so check it when you upgrade Next. The test reads only the source, so also open a form page twice in a production build and see the loading frame both times.
- **There is no refresh in the background on a tab change.** In this Next version `router.refresh()` empties the cache for every page, so a refresh each time a tab is shown would bring the loading frame back on the next tab.
- **Scroll position.** The Recipes list, Groceries, Pantry, and More come back where they were left (`components/keep-scroll.tsx`, rules in `lib/nav/scroll.ts`). Plan scrolls to today itself.
- **Pictures.** A signed picture address is handed out again for half an hour, so a page read again does not download the picture again (`lib/recipes/images/signed-url-cache.ts`). The memory belongs to one server instance, so this is best effort.
- **Intro line.** It holds for an hour (`lib/voice/intros.ts`), so a refresh does not change it.

## The app bar

- The bar is `components/app-bar.tsx`. The layout renders it through `components/app-shell.tsx`. The bar needs no data, so it draws at once. The tabs sit behind `Suspense`, because they need the member's role.
- From left to right the bar holds the logo mark (linked to home), the page title, on a wide screen the links, and the page's one primary action. A page may add one secondary action, an icon button just before the primary one. The name "Beryl" is not repeated as text in the signed-in bar. Nothing else goes in the bar: no back link, no third action, no account icon. A page's back link is the first element in the page.
- The bar is sticky. It stays at the top while the page scrolls, on a phone and on a wide screen. The root `scroll-padding-top` keeps anchors such as `#to-fix` clear of it.
- The title and the action come from parallel routes, because the bar is in the layout and they belong to a page. The layout takes a `title` prop and an `action` prop. They are the `@title` and `@action` slots (`app/(app)/@title/` and `app/(app)/@action/`).
- Each slot has four files. `[...path]/page.tsx` matches every path below the root, and `page.tsx` matches the root, because a catch-all does not match `/`. Both ask the pure map for the path (and, for the action, the viewer's role) and draw the result or nothing. `default.tsx` draws nothing, for a path the slot does not know. `loading.tsx` runs while a new page loads. The action slot's draws nothing. The title slot's is a small client component that reads the path and draws the new page's title from the same pure map. So the last page's title and action never stay in the bar while a new page loads.
- The catch-all and the root page are on purpose. A parallel slot keeps its old content on a client navigation when the new path has no match in the slot. A page that always matches means the slot is drawn again every time.
- The title and the action are rendered on the server. They read the cached `getViewer()`, so they add no query. Their rules are in `lib/nav/bar-title.ts` and `lib/nav/bar-actions.ts`. They only choose what to show: the page checks its own role, and row-level security enforces access.
- To give a page a title, add a rule to `BAR_TITLES`. Mark it `heading: true` for a fixed title, which is the page's `h1`, and pass no `title` to `<Page>`. Mark it `heading: false` for a title that comes from data. The bar then shows the section name as plain text, and the page passes its full title to `<Page>`. Every page has exactly one `h1`. A fixed title also means its `loading.tsx` has no heading, and a data title means its `loading.tsx` uses `titlePlaceholder`.
- To give a page an action, add a rule to `BAR_ACTIONS`. A page with no rule has an empty slot.
- A rule may carry one `secondary` action: a label, an address, an icon name, and its own roles. It is a shortcut to a page that has another way in, and it never stands alone. The recipe list has one, "Import from web", which leads to the Import page. It is the way in: Import has no tab. A role sees the secondary action only if it sees the primary one and is in the secondary action's own roles, which are the roles of the page it leads to. `components/bar-actions.tsx` draws it as an icon button with the label as its accessible name and tooltip. The bar has room for one on a 360px phone, beside a short title. Do not add a second.
- A recipe action or heading needs the recipe. It shows only when the recipe exists and the viewer can see it, so a missing recipe has no Edit button, and the not-found page keeps one `h1`. The slots call `getRecipe`, the cached lookup the recipe page makes too, so the normal path adds no query. Not found is a normal answer. A failed lookup draws no action and the bar never throws. On the edit page a failed lookup keeps "Edit recipe" as the bar's `h1`, because the error page then holds no heading of its own. The page shows the error itself.
- A test lists every page in `app/(app)/` with its action and its secondary action for each role, and its title. It fails when a new page is not in the list, so each new page gets a decision. It also reads each page and loading file to check where the `h1` lives.

## The More page

The More page (`/settings`) is static. It reads no data and makes no role lookup, so every row is in the first paint, for every signed-in person, with no `Suspense` and no placeholder. The sections are fixed, in this order:

1. **Household:** Members, Household, Preferences.
2. **Catalog:** Ingredients (#378).
3. **Devices:** Devices.
4. **App:** Appearance, About Beryl, Feedback (#339). Feedback is for every member to open: an admin sees and triages all of it, and an editor sees what they sent.
5. **Account:** Account, then Sign out as the last item, in its own wrapper with bottom spacing above the tab bar.

The proxy already requires a session, so showing Sign out at once is safe. Each page behind a row calls `requireRole` and refuses plainly when the role cannot open it. Admins and editors can open every row except Members, which is for admins: an editor who opens it sees one plain line, "Only admins can manage members", with the back link. The markup test lists the order with `it.each` (#354, after #344 and #348).

## When a page fails

`app/(app)/error.tsx` catches an error thrown while a signed-in page loads, such as a failed query. It sits inside the group layout, so the bar and tabs stay. It shows one plain sentence, "Try again" (Next's `retry`, which fetches the page again), and a link to Recipes. It never shows the error's message. It logs only the `digest`, which matches the server log. It keeps one `h1`: where the bar holds the page's fixed title, the sentence is a paragraph, and elsewhere it is the `h1`. `app/global-error.tsx` shows the same content when the root layout fails, with its own document and the bar from the sign-in page. Queries still throw as before.

## Pages still check their own role

A layout does not run again when a person moves between pages in it. So the layout is not a security check. Every page calls `requireRole` with its own roles, as before. The shell only chooses what to show. Row-level security enforces access.

## Sub tabs of Recipes

The Recipes tab has two sub tabs, "Recipes" (`/recipes`) and "To fix" (`/recipes/to-fix`), drawn by `recipes/recipe-tabs.tsx` at the top of each page. Each is its own page with its own address and `loading.tsx`, and not a client switch, so the back button works. The loading frames draw the tabs too, because they need no data. The count on "To fix" is `ToFixCount`, behind its own `Suspense`, and it shares the cached `getAttentionSummary()` with the Recipes tab badge (`AttentionBadge`, passed to the tab bar for the `recipes` tab). The Import page has no To fix section, and every link to the list uses `toFixHref()`. Both pages have the bar title "Recipes" (`BAR_TITLES`). `/recipes/to-fix` marks the Recipes tab, and the bar has no action there. It is in the no-refresh list in `lib/nav/refresh.ts`, because its fix forms hold input. Old To fix addresses redirect there: `/attention`, and `/import` with a `recipe` or `limit` value (`redirects()` in `next.config.ts`).

## The Pantry page

`/groceries/pantry` (#436) lists the pantry items that recipes use, each with its level now and controls that save on tap. It sits under Groceries: it marks the Groceries tab and has the bar title "Pantry" (`BAR_TITLES`, a fixed `h1`) and no action. It has no row in More. It is the Pantry sub tab of Groceries, so it has no back link. It has no text field, so Coming back to the app may refresh it. See [Stock check](stock-check.md#the-pantry-page).

## Sub tabs of Groceries

Groceries has two sub tabs, "List" (`/groceries`) and "Pantry" (`/groceries/pantry`), drawn by `groceries/grocery-tabs.tsx` from `groceries/layout.tsx`. They use the same pills as the Recipes sub tabs. A layout cannot read the path, so the tabs are a small client component that does, and they draw only on those two pages. The review page keeps its back link. Each is its own page with its own address and `loading.tsx`.

## Import

Import has no tab. Its way in is the "Import from web" button in the Recipes app bar, and `/import` marks the Recipes tab (`activeTab` in `lib/nav/tabs.ts`). The page has a back link to Recipes. All `/import/...` addresses still work.

## The tab bar

- The four tabs are Plan, Recipes, Groceries, and More. The tab list and role rules are in `lib/nav/tabs.ts`. The current tab comes from the path. A page inside a section marks the section tab.
- A press marks the tab current at once and softens it until the new path arrives. This is the only client state in the bar. A press with a modifier key, or on the page already shown, does not wait (`lib/nav/press.ts`).
- Tab links use the default prefetch. For these dynamic pages, Next prefetches the loading state and not the data, so a tab costs no queries until it is pressed. Do not set `prefetch={true}` on tabs: that would fetch every tab's data.
- The count is a server component passed into the client bar, behind `Suspense`.
- On a wide screen the links sit in the app bar, after the title and before the action. They show icons only from 72rem, where the bar has the room. The current link is a surface pill with an outline, because the accent tint is almost the same as the band.

## Forms

- A form that sends a server action shows a pending state and cannot be sent twice. Use `useActionState` (its `pending` value) or the shared `SubmitButton` in `components/submit-button.tsx`, which uses `useFormStatus`.
- A GET form that only filters a list, such as the recipe search, uses `next/form`. Submitting is a client navigation that keeps the shell. It is still a plain form without JavaScript. The results sit in a `Suspense` boundary keyed by the search, so the page shows a busy skeleton while they load.
- A form works without JavaScript wherever it did before. Extra behaviour, such as the appearance preview, is added on top.

## Coming back to the app

A recipe can be added in Safari, through the share-sheet Shortcut, while the Home Screen app waits in the background. When the person returns, the app asks the server for fresh data once.

- `components/refresh-on-return.tsx` is in the group layout. It calls `router.refresh()` when the page becomes visible again (`visibilitychange`), and when a page is restored from the back-forward cache (`pageshow` with `persisted`).
- It runs at most once every 30 seconds, counted from the last refresh or the page load.
- A refresh also empties the client cache, so no tab shows data from before the person left.
- It never runs on a page with an editor or settings form, so it cannot disturb unsaved input. It waits, and runs when the person goes to a page with no form. Those pages are the recipe editor, Import, and every page under Settings except the list. The list is in `lib/nav/refresh.ts`. Add a new form page there.
- There is no polling and no realtime subscription. The rules are pure code with unit tests.

## The proxy

`proxy.ts` only refreshes the session and sends signed-out visitors to sign-in. It costs one token check on each request. Its matcher skips build files, images and fonts, and the install files: the manifest and the icons. Those must load with no session, because a browser fetches them with no cookies. A test checks the matcher.

It must still run on prefetch requests. A page may read the session while it renders, and only the proxy can write a refreshed token back.

## Not done

- Same-document view transitions between tabs. They add risk for little gain while the loading frames already answer a tap.
