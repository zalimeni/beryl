# Sign-in and roles

This page explains how people sign in, what each role may do, and how to set up a new deployment.

## How sign-in works

People sign in with their email and a one-time code. There are no passwords.

1. The person enters their email on `/sign-in`.
2. Supabase emails them a code.
3. They type the code into the same page. They are now signed in.

We chose a code over a magic link because it suits phones better. On a phone, a link in an email often opens in the mail app's own browser. The session then lands in that browser, not the one the person started in. A code keeps everything in one browser. Some email scanners also open links to check them, which can use up a one-time link before the person clicks it. The same email can still carry a link as a fallback (see [Email templates](#email-templates)).

The sign-in form never creates an account. Only people the owner creates or an admin invites can sign in.

## Roles

Every person who may use the app has one row in the `members` table. The row holds their role.

| Role        | What they can do                                       |
| ----------- | ------------------------------------------------------ |
| `admin`     | Everything, including managing members.                |
| `editor`    | Recipes, plans, and groceries. Cannot manage members.  |
| `groceries` | The grocery list only. No recipes or plans.            |
| No row      | Nothing. They see a "No access" page after signing in. |

A role change takes effect on the person's next request. They do not need to sign in again.

## Where access is enforced

The database enforces access with row-level security (RLS). Every table has RLS turned on. Every policy applies to the `authenticated` role only. The `anon` role (a signed-out request) has no privileges on any table.

The web app also checks roles, but only to decide what to show. If the app shows a button by mistake, the database still refuses the request.

The one exception is sending an invite. That step uses the secret key, which bypasses RLS. So the server checks that the caller is an admin before it sends the invite. The new `members` row is then written with the admin's own session, so RLS checks it too.

## Policy table

"Rows" means the operation works on every row. "None" means reads return no rows and writes change nothing or fail. "Denied" means the role has no privilege at all, so the request fails.

| Table                   | Operation | admin | editor  | groceries | Signed in, no row | anon   |
| ----------------------- | --------- | ----- | ------- | --------- | ----------------- | ------ |
| `recipes`               | all four  | Rows  | Rows    | None      | None              | Denied |
| `recipe_ingredients`    | all four  | Rows  | Rows    | None      | None              | Denied |
| `canonical_ingredients` | all four  | Rows  | Rows    | None      | None              | Denied |
| `ingredient_aliases`    | all four  | Rows  | Rows    | None      | None              | Denied |
| `members`               | select    | Rows  | Own row | Own row   | None              | Denied |
| `members`               | insert    | Yes   | None    | None      | None              | Denied |
| `members`               | update    | Rows  | None    | None      | None              | Denied |
| `members`               | delete    | Rows  | None    | None      | None              | Denied |

"All four" means select, insert, update, and delete.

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

All three are `security definer` functions with an empty `search_path`. They read `members` as its owner, so the `members` policies can call them without looping. They return nothing about other people, except that `can_claim_first_admin()` tells a signed-in user whether the household has any members.

`claim_first_admin()` locks `members` while it checks and inserts. Two people who claim at the same moment cannot both become admin. Anonymous Supabase users cannot claim admin.

## Before the pull request merges

The migration applies when the pull request merges. From that moment `claim_first_admin()` works for any signed-in user, because `members` is empty. Whoever calls it first becomes admin. So, before you merge:

1. **Turn off public sign-up.** In the Supabase dashboard, turn off "Allow new users to sign up".
2. **Turn off anonymous sign-ins.**
3. **Check `auth.users`.** In the dashboard, open Authentication, then Users. Confirm it holds only the users you expect. Delete any you do not recognise.

Then merge, and claim admin right away (steps 4 to 6 below). Do not leave a gap between the merge and the claim.

## Set up a new deployment

Do these steps in order. Do step 1 before anyone can reach the app, and before the pull request that adds the `members` table merges.

1. **Turn off public sign-up.** In the Supabase dashboard, open the Authentication settings for sign-in and providers. Turn off "Allow new users to sign up". Keep the Email provider on. Keep anonymous sign-ins off. While sign-up is on, a stranger could create an account and claim admin before you do.
2. **Set the URLs and email templates.** See [Supabase Auth settings](#supabase-auth-settings).
3. **Set the environment variables.** See [configuration.md](configuration.md). Include `SUPABASE_SECRET_KEY` on the server if you want to invite people from the app.
4. **Create the first user.** In the Supabase dashboard, open Authentication, then Users. Choose "Add user", then "Create new user" with your email. Or choose "Send invitation".
5. **Sign in.** Open the app and sign in with that email and the code you receive.
6. **Claim admin.** The app shows "No access yet" and a "Claim admin" button. Press it straight after the merge. You are now the admin. The button never appears again once anyone is a member.
7. **Invite everyone else** from Settings, then Members.

## Supabase Auth settings

Set these in the Supabase dashboard. Replace each placeholder with your own value. Never commit real values to the repo.

### URL configuration

Open Authentication, then URL Configuration.

- **Site URL:** `<your-production-url>`, for example the app's Vercel domain.
- **Redirect URLs:** add `<your-production-url>/**`. For Vercel preview deployments, add `<your-preview-url-pattern>/**`. For local development, add `http://localhost:3000/**`.

### Email templates

Open the email templates under Authentication. Supabase uses the "Magic link" template for sign-in codes and the "Invite user" template for invites.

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

**Invite user.** Point the link at the app's confirm page:

```html
<h2>You are invited to Beryl</h2>
<p>
  <a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite"
    >Accept the invite</a
  >
</p>
```

The confirm page does not sign the person in on load. They must press Continue. This stops email scanners from using up the link.

Keep the default code length (6 digits) and a short expiry. Supabase allows 6 to 10 digits, and the app accepts any length in that range.

## Managing members

Admins use Settings, then Members.

- **Invite:** enter an email, a name, and a role. The app sends a Supabase invite and adds the `members` row.
- **Change role:** pick a role and press Save.
- **Remove:** press Remove. This deletes the `members` row only. The person can still sign in, but sees "No access".

You cannot invite an email that already has a Supabase account. This happens when you remove someone and want them back. Delete the user in the Supabase dashboard (Authentication, then Users), then invite them again.

## Manual verification checklist

Automated tests run the policies against a local database. They cannot test a live Supabase project. After the migration is applied, the owner should check these by hand.

1. In the Supabase dashboard, confirm "Allow new users to sign up" is off and anonymous sign-ins are off.
2. Run the Security Advisor (under Advisors in the dashboard). Confirm the `set_updated_at` search path warning is gone. Expect possible notices that `authenticated` can run the three `security definer` functions above; that access is intended.
3. Set the URL configuration and the two email templates.
4. Open the app while signed out. Confirm it sends you to `/sign-in`.
5. Enter an email that has no account. Confirm the page says a code was sent "if it has access", and that no email arrives.
6. Create your user in the dashboard. Sign in with the code. Confirm you see "No access yet" with a "Claim admin" button.
7. Press "Claim admin". Confirm you reach the home page and your role shows as Admin.
8. In the dashboard SQL editor, run `select public.claim_first_admin();`. Confirm it fails. (The editor runs as `postgres` with no user, so it fails with "sign in before claiming admin".)
9. Open Settings, then Members. Invite a second email as Editor. Confirm the email arrives and that its link opens `/auth/confirm`. Press Continue and confirm the new person reaches the home page as Editor.
10. As the editor, open `/settings/members`. Confirm the app sends you to the home page.
11. Invite a third email as Groceries. As that person, confirm the home page shows the Groceries role.
12. In the dashboard SQL editor, use the role selector to run as the groceries person (role `authenticated`, that user). Run `select * from recipes;`. Confirm it returns no rows. Run `insert into recipes (title) values ('test');`. Confirm it fails with a row-level security error.
13. In the SQL editor, run as `anon`. Run `select * from recipes;`. Confirm it fails with "permission denied".
14. As the admin, change the editor to Groceries. Reload as that person. Confirm the new role shows without signing in again.
15. As the only admin, try to change your own role. Confirm the app refuses with "You cannot remove or demote the last admin".
16. Remove the groceries person. Confirm they now see "No access yet" with no "Claim admin" button.
17. Sign out. Confirm you return to `/sign-in`, and that other devices stay signed in.
18. Remove `SUPABASE_SECRET_KEY` from a preview deployment. Confirm the invite form shows "Inviting is not set up on this server" and the rest of the app works.
19. Build the app and search the files under `.next/static` for `SUPABASE_SECRET_KEY` and for the secret key's value. Confirm neither appears.
