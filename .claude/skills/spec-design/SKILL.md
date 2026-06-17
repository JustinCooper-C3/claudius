---
name: spec-design
description: Generate design document for a feature spec -- Phase 2
arguments: feature - the feature name, e.g. user-auth
user_invocable: true
---

# /spec-design <feature>

Generate the **design.md** document for an existing feature spec. This is Phase 2 of the spec workflow -- requirements must already exist and be reviewed before running this command.

## Instructions

When the user runs `/spec-design <feature>`:

1. **Resolve the spec path:**
   ```bash
   bash .claude/scripts/resolve-spec.sh <feature>
   ```
   - If exit code 0: use the returned path
   - If exit code 1: error -- no spec found. Suggest `/spec-new <feature>` first.
   - If exit code 2: multiple matches found -- show them and ask the user to disambiguate

2. **Validate phase prerequisites:**
   - Check that `<resolved-path>/requirements.md` exists. If not, error and suggest `/spec-new <feature>` first.
   - Check that `<resolved-path>/design.md` does NOT already exist. If it does, ask the user whether to regenerate (overwrite) or cancel.

3. **Fork the design-writer agent** to create design.md:
   - Pass the feature name, resolved path, and any additional context from the user's prompt
   - The agent reads the approved `requirements.md` as its primary input
   - The agent reads project docs (CLAUDE.md including the Documentation Reference table, docs/, existing code) for context
   - The agent **must discover and catalog relevant documentation** -- reading every document in the Documentation Reference table that relates to this feature, plus searching for additional sources (API specs, schema definitions, ADRs, infrastructure docs)
   - The agent populates the Architecture References table in design.md with all consulted documents
   - The agent creates **only design.md** (NOT tasks.md)
   - Use the agent definition at `.claude/agents/design-writer.md`

4. **Report to the user:**
   - Show a summary: technical approach sections, file inventory count, key decisions count
   - List documentation sources consulted during design
   - If new documentation was found that isn't in CLAUDE.md's Documentation Reference table, recommend the user add it
   - Tell the user to **review and adjust design.md** before proceeding
   - Suggest next step: `/spec-tasks <feature>` to generate the task breakdown

## Examples

```
User: /spec-design user-auth
Claude: Resolving spec path for "user-auth"...
        Found: specs/20260216-1234-user-auth/

        Generating design from approved requirements...

        Design created:
          - design.md (3 technical sections, 12 files in inventory, 4 key decisions)

        Please review and adjust design.md, then run:
          /spec-tasks user-auth

User: /spec-design user-auth
Claude: design.md already exists at specs/20260216-1234-user-auth/.
        Regenerate (overwrite existing design)? Or cancel?
```
