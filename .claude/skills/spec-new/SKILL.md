---
name: spec-new
description: Create a new feature spec -- Phase 1: requirements
arguments: feature - the feature name in kebab-case; --app <pkg> - place spec under apps/<pkg>/; --global - place spec under global/
user_invocable: true
---

# /spec-new <feature> [--app <pkg>] [--global]

Create a new feature specification directory and generate the **requirements.md** document. This is Phase 1 of the spec workflow -- design and tasks are created in subsequent phases after user review.

## Instructions

When the user runs `/spec-new <feature> [--app <pkg>] [--global]`:

1. **Parse arguments:**
   - Feature name is required (error if missing)
   - `--app <pkg>` places the spec under `docs/specs/apps/<pkg>/`
   - `--global` places the spec under `docs/specs/global/`
   - Default (no flag) places the spec under `docs/specs/`

2. **Validate the feature name:**
   - Must be provided (error if missing)
   - Should be kebab-case (warn if not)

3. **Generate the spec directory name:**
   - Always prepend today's date as `YYYYMMDD-` prefix (e.g., `20260216-user-auth`)
   - Auto-extract ticket number from git branch: run `git branch --show-current`
     - If branch matches `feature/NNNN-*` or `NNNN-*` (where NNNN is digits), include ticket: `YYYYMMDD-NNNN-feature`
     - Otherwise, just use: `YYYYMMDD-feature`
   - Combine to get the resolved name

4. **Resolve the spec path:**
   - Default (flat): `docs/specs/<resolved-name>/`
   - `--app <pkg>`: `docs/specs/apps/<pkg>/<resolved-name>/`
   - `--global`: `docs/specs/global/<resolved-name>/`
   - Verify the directory doesn't already exist (error if exists)

5. **Create the spec directory:**
   ```bash
   mkdir -p <resolved-path>
   ```

6. **Fork the spec-writer agent** to create requirements.md:
   - Pass the feature name, resolved path, and any additional context from the user's prompt
   - The agent reads `docs/specs/_templates/` for structure
   - The agent reads project docs (CLAUDE.md, docs/, existing code) for context
   - The agent **must discover and catalog relevant documentation** -- searching `docs/`, README files, ADRs, API specs, and code comments
   - The agent populates the Architecture References table in requirements.md with discovered documents
   - The agent creates **only requirements.md** (NOT design.md or tasks.md)
   - Use the agent definition at `.claude/agents/spec-writer.md`

7. **Report to the user:**
   - Show the spec directory and resolved path
   - Show a summary of user stories and requirement count
   - List documentation sources discovered and referenced
   - If new documentation was found that isn't in CLAUDE.md's Documentation Reference table, recommend the user add it
   - Tell the user to **review and adjust requirements.md** before proceeding
   - Suggest next step: `/spec-design <feature>` to generate the design document

## Examples

```
# Basic usage (flat layout)
User: /spec-new user-auth
Claude: Creating spec for feature "user-auth"...
        Branch: feature/1234-login-page
        Resolved name: 20260216-1234-user-auth

        Requirements created at docs/specs/20260216-1234-user-auth/:
          - requirements.md (4 user stories, R-001 through R-004)

        Please review and adjust requirements.md, then run:
          /spec-design user-auth

# Monorepo app-scoped spec
User: /spec-new user-auth --app web
Claude: Creating spec at docs/specs/apps/web/20260216-user-auth/...
        ...
        Please review and adjust requirements.md, then run:
          /spec-design user-auth

# Monorepo global spec
User: /spec-new shared-types --global
Claude: Creating spec at docs/specs/global/20260216-shared-types/...
        ...
        Please review and adjust requirements.md, then run:
          /spec-design shared-types
```
