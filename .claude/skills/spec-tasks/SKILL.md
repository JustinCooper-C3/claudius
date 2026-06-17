---
name: spec-tasks
description: Generate task breakdown for a feature spec -- Phase 3
arguments: feature - the feature name, e.g. user-auth
user_invocable: true
---

# /spec-tasks <feature>

Generate the **tasks.md** document for an existing feature spec. This is Phase 3 (final phase) of the spec workflow -- both requirements and design must already exist and be reviewed before running this command.

## Instructions

When the user runs `/spec-tasks <feature>`:

1. **Resolve the spec path:**
   ```bash
   bash .claude/scripts/resolve-spec.sh <feature>
   ```
   - If exit code 0: use the returned path
   - If exit code 1: error -- no spec found. Suggest `/spec-new <feature>` first.
   - If exit code 2: multiple matches found -- show them and ask the user to disambiguate

2. **Validate phase prerequisites:**
   - Check that `<resolved-path>/requirements.md` exists. If not, error and suggest `/spec-new <feature>` first.
   - Check that `<resolved-path>/design.md` exists. If not, error and suggest `/spec-design <feature>` first.
   - Check that `<resolved-path>/tasks.md` does NOT already exist. If it does, ask the user whether to regenerate (overwrite) or cancel.

3. **Fork the tasks-writer agent** to create tasks.md:
   - Pass the feature name, resolved path, and any additional context from the user's prompt
   - The agent reads the approved `requirements.md` and `design.md` as its primary inputs
   - The agent reads project docs (CLAUDE.md including the Documentation Reference table, existing code) for context
   - The agent reads documents referenced in the design's Architecture References table
   - Tasks that involve following specific standards, API contracts, or architectural patterns should reference the relevant documentation in their Details field
   - The agent creates **only tasks.md**
   - Use the agent definition at `.claude/agents/tasks-writer.md`

4. **Validate the result:**
   ```bash
   bash .claude/scripts/validate-spec.sh <resolved-path>
   ```

5. **Report to the user:**
   - Show a summary: task count, phase groupings, requirement coverage
   - Tell the user to **review and adjust tasks.md** before implementing
   - Suggest next step: `/task-run-all <feature>` to run all tasks, or `/task-next <feature>` to start one at a time

## Examples

```
User: /spec-tasks user-auth
Claude: Resolving spec path for "user-auth"...
        Found: specs/20260216-1234-user-auth/

        Generating tasks from approved requirements and design...

        Tasks created:
          - tasks.md (12 tasks: 2 Setup, 6 Core, 2 Integration, 2 Testing)
          - All 15 requirement IDs covered

        Spec complete! Review tasks.md, then run:
          /task-run-all user-auth   -- run all tasks sequentially
          /task-next user-auth      -- start tasks one at a time

User: /spec-tasks user-auth
Claude: tasks.md already exists at specs/20260216-1234-user-auth/.
        Regenerate (overwrite existing tasks)? Or cancel?
```
