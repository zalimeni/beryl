# Beads Task Management

This directory contains beads configuration for the Beryl project.
Beads is Steve Yegge's task management system for AI coding agents.

## Installation

Install the `bd` CLI tool using one of these methods:

```bash
# NPM (recommended)
npm install -g @beads/bd

# Go
go install github.com/steveyegge/beads/cmd/bd@latest

# Homebrew (macOS)
brew install beads
```

## Quick Start

After installing `bd`, initialize the database:

```bash
bd init --force
```

## Basic Commands

```bash
bd create "Task description" -t task    # Create a task
bd list                                  # List all issues
bd ready                                 # Find work with no blockers
bd show <id>                             # Show issue details
bd close <id>                            # Close an issue
```

## Resources

- [Beads Repository](https://github.com/steveyegge/beads)
- [Quickstart Guide](https://github.com/steveyegge/beads/blob/main/docs/QUICKSTART.md)
- [Steve Yegge's Blog Post](https://steve-yegge.medium.com/introducing-beads-a-coding-agent-memory-system-637d7d92514a)
