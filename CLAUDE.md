# CLAUDE.md - AI Assistant Guidelines for Beryl

## Project Overview

Beryl is an AI-powered web application for meal planning and shopping list maintenance, written in Go.

## Quick Reference

```bash
# Build
make build              # or: go build -o bin/server ./cmd/server

# Run tests
make test               # or: go test ./...
make test-race          # with race detection
make test-cover         # with coverage report

# Lint
make lint               # or: golangci-lint run

# Development server with hot reload
air                     # requires: go install github.com/air-verse/air@latest

# Docker
docker compose up       # start app + PostgreSQL
docker compose up -d    # detached mode
docker compose down     # stop services

# Pre-commit hooks (one-time setup)
pip install pre-commit && pre-commit install
```

## Architecture

### Planned Directory Structure

```
beryl/
├── cmd/                    # Application entrypoints
│   └── server/             # Main web server
├── internal/               # Private application code
│   ├── api/                # HTTP handlers and routing
│   ├── domain/             # Core business logic and entities
│   ├── storage/            # Database and persistence
│   └── ai/                 # AI/LLM integration
├── pkg/                    # Public libraries (if any)
├── web/                    # Frontend assets
├── migrations/             # Database migrations
└── testdata/               # Test fixtures
```

## Code Conventions

### Go Style

- Follow [Effective Go](https://go.dev/doc/effective_go) and the [Go Code Review Comments](https://github.com/golang/go/wiki/CodeReviewComments)
- Use `gofmt` for formatting (enforced by CI)
- Prefer table-driven tests
- Keep functions short and focused; extract when exceeding ~40 lines
- Use meaningful variable names; avoid single letters except for loop indices and receivers
- Error messages should be lowercase without punctuation (Go convention)
- Wrap errors with context: `fmt.Errorf("fetch recipe %d: %w", id, err)`

### Naming

- Use MixedCaps/mixedCaps, not underscores
- Acronyms should be consistent case: `HTTPClient`, `userID`
- Interface names: single-method interfaces end in `-er` (e.g., `Reader`, `Planner`)
- Package names: short, lowercase, no underscores

### Error Handling

- Always handle errors explicitly; never use `_` to ignore errors unless justified with a comment
- Return errors rather than panic; reserve panic for truly unrecoverable situations
- Use sentinel errors or custom error types for errors that callers need to check

### Testing

- Test files live alongside source: `foo.go` -> `foo_test.go`
- Use subtests for related test cases: `t.Run("case name", func(t *testing.T) {...})`
- Prefer real implementations over mocks when practical
- Use `testdata/` directory for test fixtures

## Task Planning with Beads

This project uses Steve Yegge's "beads" approach for task decomposition:

1. **Break tasks into small, independent units** - Each bead should be completable in one focused session
2. **Beads should be testable** - Every change should have a clear way to verify correctness
3. **String beads linearly when dependent** - Identify dependencies and order work accordingly
4. **Parallelize independent beads** - Work on unrelated features simultaneously when possible
5. **File new beads for discovered work** - When you encounter bugs, refactoring opportunities, or improvements while working on an unrelated bead, do not fix them inline. Instead, create a new bead (todo item or issue) to address it later. Stay focused on the current bead.

When planning work, create explicit bead lists in todo items or comments. Resist the temptation to "fix while you're in there" — scope creep derails beads.

## Development Workflow

### Before Making Changes

1. Understand the existing code before modifying - read relevant files first
2. Check for existing patterns in the codebase and follow them
3. Run tests to ensure a clean starting state

### Making Changes

1. Make minimal, focused changes that address the specific request
2. Don't add speculative features or "improvements" beyond what's asked
3. Prefer editing existing files over creating new ones
4. Keep commits atomic and well-described

### After Making Changes

1. Run `go build ./...` to verify compilation
2. Run `go test ./...` to verify tests pass
3. Run `golangci-lint run` if configured
4. Commit with a clear message describing the "why"

## Common Patterns

### HTTP Handlers

```go
func (h *Handler) GetRecipe(w http.ResponseWriter, r *http.Request) {
    id := chi.URLParam(r, "id")

    recipe, err := h.recipes.Get(r.Context(), id)
    if err != nil {
        h.handleError(w, r, err)
        return
    }

    h.respond(w, r, http.StatusOK, recipe)
}
```

### Repository Pattern

```go
type RecipeRepository interface {
    Get(ctx context.Context, id string) (*Recipe, error)
    List(ctx context.Context, opts ListOptions) ([]*Recipe, error)
    Create(ctx context.Context, recipe *Recipe) error
    Update(ctx context.Context, recipe *Recipe) error
    Delete(ctx context.Context, id string) error
}
```

### Context Usage

- Pass `context.Context` as the first parameter to functions that do I/O
- Use context for cancellation and timeouts, not for passing values (except request-scoped data like auth)

## Security Considerations

- Never commit secrets or API keys; use environment variables
- Validate and sanitize all user input
- Use parameterized queries for database operations
- Set appropriate timeouts on HTTP clients and database connections

## AI Integration Notes

- Store AI prompts in version control for reproducibility
- Implement retry logic with exponential backoff for AI API calls
- Log AI interactions for debugging (redact sensitive user data)
- Set reasonable token limits and timeouts

## Dependencies

Keep dependencies minimal. Prefer stdlib where practical. Suggested packages:

- **Router**: `github.com/go-chi/chi/v5` - lightweight, idiomatic
- **Database**: `github.com/jackc/pgx/v5` - PostgreSQL driver
- **Config**: `github.com/caarlos0/env/v11` - environment-based config
- **Logging**: `log/slog` (stdlib) - structured logging

## Files AI Assistants Should Know About

- `CLAUDE.md` - This file; guidelines for AI assistants
- `go.mod` - Module definition and dependencies
- `Makefile` - Common development tasks
- `docker-compose.yml` - Local development services
- `.github/workflows/ci.yml` - CI pipeline configuration
- `cmd/server/main.go` - Application entrypoint
- `internal/domain/` - Core business types and logic
