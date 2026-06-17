# ADR-012: Claudius CLI Arguments

**Status:** Accepted
**Date:** 2026-03-10

## Context

Claudius is a Tauri desktop application that currently accepts no command-line arguments. All configuration flows through `claudius.toml` (file-based) and a handful of environment variables (`RUST_LOG`, `CLAUDE_CONFIG_DIR`). As the application matures, operational flags are needed for debugging, recovery, and development workflows — starting with the ability to force a fresh project registry rebuild when cached data becomes stale or corrupted.

A consistent convention for CLI arguments prevents ad-hoc flag accumulation and ensures discoverability.

## Decision

### Argument Parser

Use **clap** (derive API) for CLI argument parsing. Clap is already ubiquitous in the Rust ecosystem, provides automatic `--help` generation, and integrates cleanly with Tauri's startup flow.

### Conventions

| Convention | Rule |
|-----------|------|
| Flag naming | `--kebab-case` (e.g., `--reset-registry`, not `--resetRegistry`) |
| Short flags | Single letter, assigned sparingly and only for frequently-used flags |
| Precedence | CLI flag > environment variable > config file > compiled default |
| Boolean flags | Presence = true, absence = false. No `--no-*` negation variants unless warranted. |
| Subcommands | Not used. Claudius is a GUI app; flags modify startup behavior only. |

### Parsing Location

Arguments are parsed at the top of `run()` in `src-tauri/src/lib.rs`, before Tauri builder construction. The parsed struct is passed into setup and background tasks as needed. It is NOT stored in Tauri managed state (flags are consumed during startup, not queried at runtime).

### Initial Flags

| Flag | Type | Description |
|------|------|-------------|
| `--reset-registry` | bool | Delete cached project registry and rebuild from scratch. Discards all user customizations (groups, renames, pins, sort preferences). Projects are re-discovered from `~/.claude/` config directories. |

### Anticipated Future Flags

These are not implemented yet but inform the design:

| Flag | Description |
|------|-------------|
| `--log-level <LEVEL>` | Override logging level (trace, debug, info, warn, error) |
| `--config <PATH>` | Use an alternate `claudius.toml` config file |
| `--safe-mode` | Skip plugin loading, use default config, disable background tasks |
| `--dev-tools` | Open browser devtools on startup |

### Integration with Tauri

Tauri internally consumes some process arguments. Clap is configured with `allow_external_subcommands(true)` and `ignore_errors(true)` so it does not conflict with Tauri's own argument handling. Arguments are parsed with `try_parse()` and failures fall back to defaults silently — a GUI app should never fail to launch because of an unrecognized flag.

## Consequences

- Clap added as a dependency to `src-tauri/Cargo.toml` (derive feature only, minimal compile cost)
- `run()` gains a `CliArgs` struct parsed at the top — clean separation from Tauri setup
- Future flags follow the established conventions without needing a new ADR
- `--help` is auto-generated and available from the command line
