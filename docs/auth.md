# Sign-in and roles

This page explains how people sign in, what each role may do, and how to set up a new deployment.

## How sign-in works

The sign-in page at `/sign-in` offers two ways in by default, in this order. Google sign-in is a third way, and it is off by default (see [Google sign-in](#google-sign-in)).

1. **Email and password.** This works once the account has a password. The owner can set one in the dashboard, and each person can change theirs at `/settings/account`.
2. **Use a code instead.** The person enters their email. Supabase emails them a one-time code, and they type it into the same page.

When Google sign-in is on, the page shows "Continue with Google" above both. The person picks a Google account. Its email must match an account that already exists.

None of the methods creates an account. There is no sign-up form, and public sign-up stays off in Supabase. The owner creates every account in the Supabase dashboard (see [Create an account](#create-an-account)).

Errors do not reveal whether an account exists. A wrong email and a wrong password get the same message. The code form always says a code was sent "if it has access". The one exception is Google, when it is on: if the Google account's email has no account, the page says so. That person has just proved to Google that they own the email, so this tells no one else anything.

After signing in, every method returns the person to the page they first asked for. The app checks that path with `safeNextPath()`, so it never leaves the site.

### Google sign-in

Google sign-in is off by default. The owner must set it up by hand first, so the page hides it until then.

To turn it on:

1. Set `NEXT_PUBLIC_AUTH_GOOGLE_ENABLED=true`. Any other value, or no value, leaves it off. See [configuration.md](configuration.md).
2. Redeploy. Next.js reads the value at build time.
3. Complete the provider setup and the redirect URL. See [When Google sign-in is turned on](#when-google-sign-in-is-turned-on).

While it is off:

- The page shows no Google button, and no text that mentions Google.
- The server action that starts Google sign-in refuses. It sends the person back to `/sign-in` with a short notice that the method is turned off. The notice does not say "try again", and it does not name Google.
- `/auth/callback` sends the person to `/sign-in` with the same notice. It exchanges no code.

The code stays in the repo, so turning it on needs no code change.

When it is on, Google sign-in uses OAuth with PKCE:

1. The person presses "Continue with Google". A server action asks Supabase for the Google sign-in URL. It sets `redirectTo` to the app's own `/auth/callback`, built from the request's `Origin` header. It refuses an origin that does not match the host the request was sent to.
2. The action stores the safe return path in a short-lived cookie. The cookie is `httpOnly`, lasts ten minutes, and only `/auth/callback` can read it. Supabase stores its PKCE code verifier in a cookie too.
3. Google sends the person back through Supabase to `/auth/callback` with a one-time code.
4. The callback exchanges the code for a session. It then redirects to the stored path. On any error, it redirects to `/sign-in` with a fixed notice.

The callback redirects only to relative paths, so it cannot send anyone to another site. Supabase also checks `redirectTo` against its Redirect URLs list.

The person must finish in the same browser they started in, because the cookies live there.

Supabase links a Google sign-in to an existing account with the same email. Confirm that account's email first (see [Create an account](#create-an-account)). Otherwise Supabase may treat the Google sign-in as a new sign-up, which is off.

### Why a code and not a magic link

We offer a code rather than a magic link because it suits phones better. On a phone, a link in an email often opens in the mail app's own browser. The session then lands in that browser, not the one the person started in. A code keeps everything in one browser. Some email scanners also open links to check them, which can use up a one-time link before the person clicks it. The same email can still carry a link as a fallback (see [Email templates](#email-templates)).

## Roles

Every person who may use the app has one row in the `members` table. The row holds their role.

| Role     | What they can do                                                                               |
| -------- | ---------------------------------------------------------------------------------------------- |
| `admin`  | Everything, including managing members and every device.                                       |
| `editor` | Recipes, plans, and groceries. Adds devices, and sees and revokes only the devices they added. |
| No row   | Nothing. They see a "No access" page after signing in.                                         |

There was a third role, `groceries` (the grocery list only). On 16 Nov the owner chose to keep it; on 21 Nov the owner dropped it, because in grocery sync v2 people add items in Reminders, not in Beryl (#303). The migration removed any groceries members; an admin can add them again as editors.

A role change takes effect on the person's next request. They do not need to sign in again.

## Where access is enforced

The database enforces access with row-level security (RLS). Every table has RLS turned on. Every policy applies to the `authenticated` role only. The `anon` role (a signed-out request) has no privileges on any table.

The web app also checks roles, but only to decide what to show. If the app shows a button by mistake, the database still refuses the request.

The web app uses only the publishable key. It never uses the secret key, so every request runs as the signed-in user and RLS applies to all of them. Earlier versions used the secret key to send email invites. That code is gone.

## Policy table

"Rows" means the operation works on every row. "None" means reads return no rows and writes change nothing or fail. "Denied" means the role has no privilege at all, so the request fails.

| Table                   | Operation              | admin | editor  | Signed in, no row | anon   |
| ----------------------- | ---------------------- | ----- | ------- | ----------------- | ------ |
| `recipes`               | all four               | Rows  | Rows    | None              | Denied |
| `recipe_ingredients`    | all four               | Rows  | Rows    | None              | Denied |
| `canonical_ingredients` | all four               | Rows  | Rows    | None              | Denied |
| `ingredient_aliases`    | all four               | Rows  | Rows    | None              | Denied |
| `attention_items`       | all four               | Rows  | Rows    | None              | Denied |
| `members`               | select                 | Rows  | Own row | None              | Denied |
| `members`               | insert                 | Yes   | None    | None              | Denied |
| `members`               | update                 | Rows  | None    | None              | Denied |
| `members`               | delete                 | Rows  | None    | None              | Denied |
| `grocery_devices`       | select, insert, update | Rows  | Own     | None              | Denied |
| `grocery_purchases`     | select                 | Rows  | Rows    | None              | Denied |
| `grocery_queue`         | select, insert, delete | Rows  | Rows    | None              | Denied |

"All four" means select, insert, update, and delete.

"Own" on `grocery_devices` means the devices that editor added (`created_by`). An editor may add a device, and see, rename, and revoke their own; an admin sees, renames, and revokes every device. Each device has a purpose, `sync` or `recipes`, picked when it is added and never changed. See [Grocery sync](grocery-sync.md#device-tokens).

The grocery tables have more rules, such as a token hash that nobody can read and a queue delete that works only on pending items. See [Grocery sync](grocery-sync.md#what-beryl-stores).

Extra rules on `members`:

- Only `role` and `display_name` can change. Nobody can move a row to another user or set its timestamps.
- A trigger blocks deleting or demoting the last admin. This applies to everyone, including the Supabase dashboard. To remove the last admin, make someone else an admin first.
- Deleting a user in Supabase Auth deletes their `members` row too. The trigger still protects the last admin.

No API role can truncate a table.

## Database functions

| Function                  | Who can call it | What it does                                                                             |
| ------------------------- | --------------- | ---------------------------------------------------------------------------------------- |
| `current_member_role()`   | `authenticated` | Returns the caller's role, or null. The policies use it.                                 |
| `claim_first_admin()`     | `authenticated` | Makes the caller an admin, but only while `members` is empty. Raises an error otherwise. |
| `can_claim_first_admin()` | `authenticated` | Returns true while `members` is empty. The "No access" page uses it.                     |
| `add_member_by_email()`   | `authenticated` | Admins only. Adds an existing account as a member. See below.                            |

All four are `security definer` functions with an empty `search_path`. They read `members` as its owner, so the `members` policies can call them without looping. They return nothing about other people, except that `can_claim_first_admin()` tells a signed-in user whether the household has any members.

`claim_first_admin()` locks `members` while it checks and inserts. Two people who claim at the same moment cannot both become admin. The check after the lock is only sound at the `read committed` isolation level, which the API always uses, so the claim raises an error at any other level. Anonymous Supabase users cannot claim admin. After a successful claim, the web app fills the empty household time zone from the claimant's browser (see [Time zone](preferences.md#time-zone)). That is a normal settings update by the new admin, not part of the function.

### `add_member_by_email(member_email, member_role, member_display_name)`

This function adds an existing account as a member and returns its user id. It is the only way the app reads `auth.users`.

- It checks first that the caller is an admin. Anyone else gets "only admins can add members", whatever the email. It does this before it looks at any account, so a non-admin cannot use it to find out which emails have accounts.
- It trims the email and ignores case.
- It needs exactly one matching account. That account must have a confirmed email, must not be anonymous, and must not be deleted.
- It raises a different error for each problem: "no account has that email", "that account has not confirmed its email", "anonymous accounts cannot be members", "more than one account has that email", and "that account is already a member". The members screen turns each into a plain message.
- It never changes an existing member. Adding someone who is already a member fails, and their role stays the same. So it cannot demote the last admin.
- Only `authenticated` can run it. `anon` and `service_role` cannot. The SQL editor in the dashboard runs it with no user, so it fails there with the admin error.

## Historical comments in migrations

The comment about invites in `supabase/migrations/20261114200148_member_roles_rls.sql` is historical. It is stale. Do not edit the file, because a merged migration never changes. Use this page for the current behavior.

## Before a migration pull request merges

Each migration applies to production when its pull request merges.

### The `members` table

This note is for the migration that adds `members`. From the moment it applies, `claim_first_admin()` works for any signed-in user, because `members` is empty. Whoever calls it first becomes admin. So, before you merge:

1. **Turn off public sign-up.** In the Supabase dashboard, turn off "Allow new users to sign up".
2. **Turn off anonymous sign-ins.**
3. **Check `auth.users`.** In the dashboard, open Authentication, then Users. Confirm it holds only the users you expect. Delete any you do not recognise.

Then merge, and claim admin right away (steps 4 to 6 below). Do not leave a gap between the merge and the claim.

### Password sign-in

The migration that adds `add_member_by_email()` grants nothing to anyone who is not an admin, so it is safe to apply at any time. The web app in the same pull request needs the Supabase settings first. Before you merge, set the password settings (see [Supabase Auth settings](#supabase-auth-settings)). After the merge, remove `SUPABASE_SECRET_KEY` from Vercel.

## Set up a new deployment

Do these steps in order. Do step 1 before anyone can reach the app, and before the pull request that adds the `members` table merges.

1. **Turn off public sign-up.** In the Supabase dashboard, open the Authentication settings for sign-in and providers. Turn off "Allow new users to sign up". Keep the Email provider on. Keep anonymous sign-ins off. While sign-up is on, a stranger could create an account and claim admin before you do.
2. **Set the URLs and the email template.** See [Supabase Auth settings](#supabase-auth-settings).
3. **Set the environment variables.** See [configuration.md](configuration.md). The app needs only the project URL and the publishable key.
4. **Create your account.** See [Create an account](#create-an-account).
5. **Sign in.** Open the app and sign in with your password or an emailed code.
6. **Claim admin.** The app shows "No access yet" and a "Claim admin" button. Press it straight after the merge. You are now the admin. The button never appears again once anyone is a member.
7. **Add everyone else.** Create each person's account in the dashboard, then add them from Settings, then Members.

## Create an account

Only the owner creates accounts, in the Supabase dashboard.

1. Open Authentication, then Users.
2. Choose "Add user", then "Create new user".
3. Enter the person's email.
4. Optionally enter a password. Without one, the person signs in with an emailed code. They can set a password later at `/settings/account`.
5. Turn on "Auto Confirm User". The app cannot add an account whose email is not confirmed.
6. Choose "Create user".

Do not use "Send invitation". The app no longer handles invite links.

The account can now sign in, but it has no access until an admin adds it as a member.

## Supabase Auth settings

Set these in the Supabase dashboard. Replace each placeholder with your own value. Never commit real values to the repo.

### OAuth server for the connector

The Claude connector signs in through the Supabase Auth OAuth 2.1 server and the consent page at `/oauth/consent`. Its settings, and why the Site URL must be the bare web app origin, are in [connector.md](connector.md#supabase-auth-settings).

### URL configuration

Open Authentication, then URL Configuration.

- **Site URL:** `<your-production-url>`, for example the app's Vercel domain.
- **Redirect URLs:** the default setup needs none. Google sign-in needs some (see [When Google sign-in is turned on](#when-google-sign-in-is-turned-on)).

### Email provider and passwords

Keep the Email provider on. It covers both passwords and emailed codes.

- Set a minimum password length of at least 8, under the password settings. The app asks for 8 too.
- "Secure password change" is optional. When it is on, a person who signed in more than a day ago must sign in again before they change their password. The app tells them so.

### Email templates

Open the email templates under Authentication. Supabase uses the "Magic link" template for sign-in codes. The app no longer sends invites, so the "Invite user" template does not matter.

**Magic link** (sign-in). Show the code. You may also add a link as a fallback:

```html
<h2>Your Beryl sign-in code</h2>
<p>Enter this code: <strong>{{ .Token }}</strong></p>
<p>
  Or
  <a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email"
    >sign in on this device</a
  >.
</p>
```

The confirm page does not sign the person in on load. They must press Continue. This stops email scanners from using up the link.

Keep the default code length (6 digits) and a short expiry. Supabase allows 6 to 10 digits, and the app accepts any length in that range.

## Managing members

Admins use Settings, then Members.

- **Add:** first create the account in the dashboard (see [Create an account](#create-an-account)). Then enter its email, choose a role, and optionally a name. Press "Add member". The person can sign in and use the app straight away.
- **Change role:** pick a role and press Save.
- **Remove:** press Remove. This deletes the `members` row only. The person can still sign in, but sees "No access". To bring them back, add their email again.

## Changing a password

Any signed-in person can open `/settings/account` and set a new password. They type it twice. It needs at least 8 characters and at most 72 bytes. Find it under More, then Account.

There is no "forgot password" email yet. A person who forgets their password can sign in with Google or an emailed code, then set a new one. The owner can also set a new password in the dashboard.

## Manual verification checklist

Automated tests run the policies and functions against a local database. They cannot test a live Supabase project or Google. After the migration is applied, the owner should check these by hand.

Setup:

1. In the Supabase dashboard, confirm "Allow new users to sign up" is off and anonymous sign-ins are off.
2. Run the Security Advisor (under Advisors in the dashboard). Expect possible notices that `authenticated` can run the four `security definer` functions above; that access is intended.
3. Set the URL configuration, the password settings, and the email template.
4. Remove `SUPABASE_SECRET_KEY` from every Vercel environment. The app no longer reads it. Consider rotating the secret key in Supabase if nothing else uses it.

Sign-in:

5. Open the app while signed out. Confirm it sends you to `/sign-in`, and that the page shows email and password, then "Use a code instead". Confirm there is no Google button and no sign-up link.
6. Open `/settings/members` while signed out. After you sign in with each method below, confirm you land on `/settings/members` (or "No access" if you are not a member yet).
7. **Code:** enter an email that has no account. Confirm the page says a code was sent "if it has access", and that no email arrives. Then sign in with your own email and code.
8. **Password:** create a second account in the dashboard with a password and "Auto Confirm User" on. Sign in with a wrong password, then with an email that has no account. Confirm both show the same message. Then sign in with the right password.
9. Open `/auth/callback?code=bad`. Confirm it ends on `/sign-in` with no notice, because Google is off.

Members:

10. As the first user, press "Claim admin". Confirm you reach the home page as Admin.
11. In the dashboard SQL editor, run `select public.add_member_by_email('someone@example.com', 'editor');`. Confirm it fails with "only admins can add members".
12. Open Settings, then Members. Add an email that has no account. Confirm the "No account has that email" message.
13. Create an account in the dashboard with "Auto Confirm User" off. Add its email. Confirm the "not confirmed" message.
14. Add the second account's email as Editor. Confirm it appears in the list. As that person, confirm the home page shows Editor.
15. Add the same email again, as Admin. Confirm the "already a member" message, and that the role stays Editor.
16. As the editor, open `/settings/members`. Confirm the app sends you to the home page. In the SQL editor, run as that user (role `authenticated`) `select public.add_member_by_email('<any email>', 'admin');`. Confirm it fails with "only admins can add members" for an email with an account and for one without.
17. In the SQL editor, run `select public.add_member_by_email('<any email>', 'groceries');` as the admin. Confirm it fails with an invalid input value for `member_role`.
18. As the only admin, try to change your own role. Confirm the app refuses with "You cannot remove or demote the last admin".
19. Remove the editor. Confirm they now see "No access yet" with no "Claim admin" button.

Account:

20. Open `/settings/account`. Enter two different passwords. Confirm the "do not match" message. Then set a new password, sign out, and sign in with it.
21. Sign out. Confirm you return to `/sign-in`, and that other devices stay signed in.
22. Build the app and search the files under `.next/static` for `SUPABASE_SECRET_KEY`. Confirm it does not appear. (Server source maps can mention it, because a supabase-js code comment does.)

## When Google sign-in is turned on

Skip this section while Google sign-in is off. Do it before you set `NEXT_PUBLIC_AUTH_GOOGLE_ENABLED=true`.

### Redirect URLs

Open Authentication, then URL Configuration. Add these Redirect URLs. Supabase uses the Site URL instead when a `redirectTo` is not on the list, and Google sign-in then fails.

- `<your-production-url>/auth/callback`
- `<your-preview-url-pattern>/auth/callback` for Vercel preview deployments, if you use Google sign-in there.
- `http://localhost:3000/auth/callback` for local development.

Use exact paths. Do not add a bare `*` or `**` that matches every site.

### Google provider

The Google provider must be on, with a client ID and secret from Google Cloud. Set these in Supabase and Google Cloud, never in the repo.

1. In Google Cloud, create an OAuth client of type "Web application".
2. Under "Authorized JavaScript origins", add `<your-production-url>`.
3. Under "Authorized redirect URIs", add your Supabase project's callback, `<your-supabase-url>/auth/v1/callback`. This is Supabase's own callback, not the app's.
4. In Supabase, open Authentication, then Sign In / Providers, then Google. Turn it on. Paste the client ID and secret.
5. Keep "Allow new users to sign up" off. A Google account with no matching account then sees the "no account" notice.

An account's email must be confirmed before Google sign-in can link to it. Use "Auto Confirm User" when you create the account.

### Turn it on

Set `NEXT_PUBLIC_AUTH_GOOGLE_ENABLED=true` in Vercel and in `apps/web/.env.local`. Redeploy.

### Manual checks

1. Open `/sign-in`. Confirm the page shows "Continue with Google" first, then email and password, then "Use a code instead".
2. **Existing account:** sign out. Press "Continue with Google" and pick the Google account whose email matches your account. Confirm you are signed in as the same user (not a new one) in Authentication, then Users.
3. **No account:** sign out. Press "Continue with Google" with a Google account whose email has no account. Confirm the page shows the "no account" notice, and that no new user appears in the dashboard.
4. Open `/auth/callback?next=https://example.com` and `/auth/callback?code=bad`. Confirm both end on `/sign-in` with the Google notice, never on another site.
