# Docs

Project documentation. Put investigation notes in `docs/spikes/`. The top-level `spikes/` folder holds frozen spike code.

- [Architecture](architecture.md): every component, where its code lives, the data flows, the security model, and the known gaps. Start here.
- [Critical user flows](critical-flows.md): the flows that must work on an iPhone, how to test them on a phone-sized screen, and what "done" looks like for each.
- [Product journeys](journeys.md): how a person moves through the app, step by step, what works end to end today, and which issue adds the rest. Check a feature against its journey before you call it done.
- [Design](design.md): the visual design system: tokens for both themes, shared components, navigation, appearance settings, and accessibility rules. Build new screens to this.
- [Navigation](navigation.md): how pages load and move: the shared layout, loading states, one auth lookup, streaming, refresh on return, and the proxy.
- [Install](install.md): add Beryl to an iPhone Home Screen, and the share-sheet Shortcut that sends it a recipe link.
- [Configuration](configuration.md): environment variables, where to set them, and the no-values-in-the-repo rule.
- [Sign-in and roles](auth.md): how people sign in, what each role may do, and how to set up a new deployment.
- [Connector](connector.md): the MCP server (read tools, and `fix_lines` for To fix) for Claude (endpoint, tools, limits, how to add it), the OAuth consent page at `/oauth/consent`, who may approve, the safety checks, and the Supabase Auth settings the owner must set.
- [Connector threat model](connector-threats.md): untrusted stored text, which tools return it, what an injected instruction could do, and the mitigations.
- [Ingredient parsing](ingredient-parsing.md): what the parser returns, the flag reasons, how to extend it, and the measured accuracy.
- [Ingredient catalog](ingredient-catalog.md): the starter catalog migration, the naming and alias rules, the buy-as kinds, why it is safe on a database with rows, the cleanup page under More (Ingredients), and its effect on flagged lines.
- [Settings, preferences, and notes](preferences.md): the household data the planner reads, who can edit it, and when notes expire.
- [Recipes](recipes.md): the recipe pages and fields, how ingredient lines are typed and read, flagged lines, and how saving works.
- [Feedback](feedback.md): the floating Send feedback button, the `feedback` table and its access rules, the triage list under More, treating the text as untrusted, and the SQL query for triage with Claude.
- [Sharing a recipe by link](sharing.md): the anonymous share link, the one public route, the token and its hash, the rate limit and what it trusts, and why every bad link looks the same.
- [Reset household data](reset.md): the admin-only Reset data button, what it deletes and keeps, and how pictures are removed.
- [Stock check](stock-check.md): stock levels, the burn-down estimate, the "Have it" / "Need it" question and Adjust chips in the grocery review, the Pantry page, the `pantry_checks` table, the stock mode, and the ask-again rule.
- [Meal plan](plan.md): the week view, adding, swapping, and removing meals, the plan week, and the `plan_entries` table.
- [Cooked log](cooked-log.md): marking meals cooked, plan versus actual, last cooked on a recipe, and the `cooked_meals` table.
- [Needs attention](needs-attention.md): the list of problems to check (the To fix sub tab of Recipes), what each action does, how other features add items, and the visible-but-quiet rule.
- [Parsing corrections](corrections.md): how fixes to parsed lines are recorded as test cases, the privacy checkbox, the export view, and the parser version rule.
- [Fixture capture](fixture-capture.md): the tool that collects anonymized real-world ingredient lines and JSON-LD structures for tests, and how to run it.
- [Corrections export](corrections-export.md): the weekly workflow that turns corrections into fixtures, the export login, the one-time setup, and the open-source model.
- [Add recipes](add-recipes.md): the share-sheet Shortcut that saves a recipe link with a device token, the `recipes` function contract, the role and rate-limit checks, and the To fix fallback.
- [Add recipes: async shares](add-recipes-async.md): design for quick shares that are never lost and show on the Import page.
- [Import log](import-log.md): the list of import runs under Import, and undo of one run: what it deletes, what it keeps, and the tables and functions behind it.
- [Grocery sync](grocery-sync.md): the `v2` design (Beryl sends its own marked lines to Reminders and knows only those), buy-as kinds, combine rules, the review step, the `v2` Shortcut contract, the data plan, the owner decisions of 21 Nov, device tokens, and deploy.
- [Testing](testing.md): browser tests on preview branches with Playwright, the seed data and test people, how to run the tests locally, and the owner setup steps.
- [Security headers](security.md): the headers every route sends, the Content Security Policy and why it is report-only for now, and how to enforce it.
