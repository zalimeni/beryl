# Edge Functions

Supabase Edge Functions and scheduled jobs. Put server-side work here
when it needs no AI. Read secrets from the Supabase secret store, never
from files in this repo.

| Function       | What it does                                       | Docs                                               |
| -------------- | -------------------------------------------------- | -------------------------------------------------- |
| `grocery-sync` | Pull and push for the iOS Reminders sync Shortcut. | [docs/grocery-sync.md](../../docs/grocery-sync.md) |

Each function is declared in `supabase/config.toml`, so the GitHub
integration can deploy it on merge.
