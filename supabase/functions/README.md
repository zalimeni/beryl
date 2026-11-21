# Edge Functions

Supabase Edge Functions and scheduled jobs. Put server-side work here
when it needs no AI. Read secrets from the Supabase secret store, never
from files in this repo.

| Function       | What it does                                       | Docs                                                   |
| -------------- | -------------------------------------------------- | ------------------------------------------------------ |
| `grocery-sync` | Pull and push for the iOS Reminders sync Shortcut. | [docs/grocery-sync.md](../../docs/grocery-sync.md)     |
| `mcp`          | The Claude connector: a read-only MCP server.      | [docs/connector.md](../../docs/connector.md)           |
| `capture`      | Share a recipe link from the iPhone share sheet.   | [docs/share-to-beryl.md](../../docs/share-to-beryl.md) |

Each function is declared in `supabase/config.toml`, so the GitHub
integration can deploy it on merge.

Each function's `core/` folder is generated from `packages/core`. Do not
edit it by hand. Run `pnpm --filter @beryl/core vendor:functions` after
changing a file listed in `packages/core/src/groceries/vendor/vendor.ts`.
