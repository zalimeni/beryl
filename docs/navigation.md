# Navigation

This page sets the rules for how pages load and how the app moves between them. The goal is that a tap on a tab shows the new page frame at once, and never feels like a full refresh. For what the tabs look like, see [Design](design.md).

Issue: #82.

## The rules

1. **The shell lives in the group layout.** Every signed-in page is in the `app/(app)/` route group. Its `layout.tsx` draws the header and tab bar once. They stay in place when pages change. A page draws only its own band and body, and never draws the header. Sign-in, confirm, callback, and no-access sit outside the group, because they have no tabs.
2. **Every route has a loading state.** Each section has a `loading.tsx` built from `components/ui/skeleton.tsx`. It draws the page frame (the band and plain blocks for cards, rows, or fields), so a tap shows the destination at once. A new route needs one. A loading file must read no cookies, so Next can prefetch it.
3. **One auth lookup per request.** Call `getViewer()`, or `requireRole()` and its relatives, from `lib/auth/session.ts`. They are cached for the request, so the layout and the page share one token check and one member query. Do not call `supabase.auth.getClaims()` or read the `members` table again. For a claim such as the email, use `getSessionClaims()`.
4. **Fetch in parallel.** Start independent queries together with `Promise.all`. The role check is a convenience, and it does not have to finish before the queries start. A redirect drops their results. Row-level security still guards every query.
5. **Secondary data streams.** Anything slow that is not the point of the page goes behind `Suspense` with a quiet fallback. The count on the Import tab, and the "To fix" list on the Import page, work this way. They never block the page frame.
6. **The layout does not re-render on a tab change.** Only the page does. So data that lives in the layout, such as the Import count, goes stale after an action unless the action calls `revalidatePath('/', 'layout')`. Actions that change flagged lines or items (save or delete a recipe, a failed import, fixing a line) do this.

## Pages still check their own role

A layout does not run again when a person moves between pages in it. So the layout is not a security check. Every page calls `requireRole` with its own roles, as before. The shell only chooses what to show. Row-level security enforces access.

## The tab bar

- The tab list and role rules are in `lib/nav/tabs.ts`. The current tab comes from the path. A page inside a section marks the section tab.
- A press marks the tab current at once and softens it until the new path arrives. This is the only client state in the bar. A press with a modifier key, or on the page already shown, does not wait (`lib/nav/press.ts`).
- Tab links use the default prefetch. For these dynamic pages, Next prefetches the loading state and not the data, so a tab costs no queries until it is pressed. Do not set `prefetch={true}` on tabs: that would fetch every tab's data.
- The count is a server component passed into the client bar, behind `Suspense`.

## Forms

- A form that sends a server action shows a pending state and cannot be sent twice. Use `useActionState` (its `pending` value) or the shared `SubmitButton` in `components/submit-button.tsx`, which uses `useFormStatus`.
- A form works without JavaScript wherever it did before. Extra behaviour, such as the appearance preview, is added on top.

## Coming back to the app

A recipe can be added in Safari, through the share-sheet Shortcut, while the Home Screen app waits in the background. When the person returns, the app asks the server for fresh data once.

- `components/refresh-on-return.tsx` is in the group layout. It calls `router.refresh()` when the page becomes visible again (`visibilitychange`), and when a page is restored from the back-forward cache (`pageshow` with `persisted`).
- It runs at most once every 30 seconds, counted from the last refresh or the page load.
- It never runs on a page with an editor or settings form, so it cannot disturb unsaved input. Those pages are the recipe editor, Import, and every page under Settings except the list. The list is in `lib/nav/refresh.ts`. Add a new form page there.
- There is no polling and no realtime subscription. The rules are pure code with unit tests.

## The proxy

`proxy.ts` only refreshes the session and sends signed-out visitors to sign-in. It costs one token check on each request. Its matcher skips build files, images and fonts, and the install files: the manifest and the icons. Those must load with no session, because a browser fetches them with no cookies. A test checks the matcher.

It must still run on prefetch requests. A page may read the session while it renders, and only the proxy can write a refreshed token back.

## Not done

- Same-document view transitions between tabs. They add risk for little gain while the loading frames already answer a tap.
- Search on the recipe list is a plain GET form, so it reloads the page. Moving it to `next/form` would make it a client navigation.
