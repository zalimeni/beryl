#!/bin/bash
#
# Install beads git hooks for Beryl project
#
# Usage: ./scripts/install-beads-hooks.sh

set -e

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
GIT_HOOKS_DIR="$REPO_ROOT/.git/hooks"

if [ ! -d "$GIT_HOOKS_DIR" ]; then
    echo "Error: Not in a git repository"
    exit 1
fi

echo "Installing beads git hooks..."

# Create pre-commit hook
cat > "$GIT_HOOKS_DIR/pre-commit" << 'HOOK_EOF'
#!/bin/sh
#
# bd (beads) pre-commit hook (with pre-commit framework chaining)
#
# This hook ensures that any pending bd issue changes are flushed to
# .beads/issues.jsonl before the commit is created, and chains with
# the pre-commit framework if installed.

# First, run pre-commit framework if available
if command -v pre-commit >/dev/null 2>&1; then
    if [ -f .pre-commit-config.yaml ]; then
        pre-commit run --hook-stage commit "$@"
        PRE_COMMIT_EXIT=$?
        if [ $PRE_COMMIT_EXIT -ne 0 ]; then
            exit $PRE_COMMIT_EXIT
        fi
    fi
fi

# Then run beads flush logic
if ! command -v bd >/dev/null 2>&1; then
    exit 0
fi

BEADS_DIR=""
if git rev-parse --git-dir >/dev/null 2>&1; then
    if [ "$(git rev-parse --git-dir)" != "$(git rev-parse --git-common-dir)" ]; then
        MAIN_REPO_ROOT="$(git rev-parse --git-common-dir)"
        MAIN_REPO_ROOT="$(dirname "$MAIN_REPO_ROOT")"
        if [ -d "$MAIN_REPO_ROOT/.beads" ]; then
            BEADS_DIR="$MAIN_REPO_ROOT/.beads"
        fi
    else
        if [ -d .beads ]; then
            BEADS_DIR=".beads"
        fi
    fi
fi

if [ -z "$BEADS_DIR" ]; then
    exit 0
fi

if [ -f "$BEADS_DIR/metadata.json" ]; then
    if grep -q '"backend"[[:space:]]*:[[:space:]]*"dolt"' "$BEADS_DIR/metadata.json" 2>/dev/null; then
        exit 0
    fi
fi

if ! bd sync --flush-only >/dev/null 2>&1; then
    echo "Error: Failed to flush bd changes to storage" >&2
    exit 1
fi

if [ -f "$BEADS_DIR/issues.jsonl" ]; then
    if [ "$(git rev-parse --git-dir)" = "$(git rev-parse --git-common-dir)" ]; then
        git add "$BEADS_DIR/issues.jsonl" 2>/dev/null || true
    fi
fi

exit 0
HOOK_EOF

# Create post-merge hook
cat > "$GIT_HOOKS_DIR/post-merge" << 'HOOK_EOF'
#!/bin/sh
#
# bd (beads) post-merge hook
#
# Triggers a bd sync after a merge to update the local database.

if ! command -v bd >/dev/null 2>&1; then
    exit 0
fi

BEADS_DIR=""
if git rev-parse --git-dir >/dev/null 2>&1; then
    if [ "$(git rev-parse --git-dir)" != "$(git rev-parse --git-common-dir)" ]; then
        MAIN_REPO_ROOT="$(git rev-parse --git-common-dir)"
        MAIN_REPO_ROOT="$(dirname "$MAIN_REPO_ROOT")"
        if [ -d "$MAIN_REPO_ROOT/.beads" ]; then
            BEADS_DIR="$MAIN_REPO_ROOT/.beads"
        fi
    else
        if [ -d .beads ]; then
            BEADS_DIR=".beads"
        fi
    fi
fi

if [ -z "$BEADS_DIR" ]; then
    exit 0
fi

if [ -f "$BEADS_DIR/metadata.json" ]; then
    if grep -q '"backend"[[:space:]]*:[[:space:]]*"dolt"' "$BEADS_DIR/metadata.json" 2>/dev/null; then
        exit 0
    fi
fi

bd sync --import-only >/dev/null 2>&1 || true

exit 0
HOOK_EOF

chmod +x "$GIT_HOOKS_DIR/pre-commit" "$GIT_HOOKS_DIR/post-merge"

echo "Beads git hooks installed successfully!"
echo ""
echo "To use beads, install the bd CLI:"
echo "  npm install -g @beads/bd"
echo "  # or: go install github.com/steveyegge/beads/cmd/bd@latest"
echo ""
echo "Then initialize the database:"
echo "  bd init --force"
