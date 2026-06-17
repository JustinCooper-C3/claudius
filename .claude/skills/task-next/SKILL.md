---
name: task-next
description: Start the next pending task for a feature spec
arguments: feature - the feature name, e.g. user-auth
user_invocable: true
---

# /task-next <feature>

Automatically find and start the next pending task for a feature.

## Instructions

When the user runs `/task-next <feature>`:

1. **Validate inputs:**
   - Feature name must be provided

2. **Resolve the spec path:**
   ```bash
   bash .claude/scripts/resolve-spec.sh <feature>
   ```
   - If exit code 0: use the returned path
   - If exit code 1: error -- no spec found
   - If exit code 2: multiple matches found -- show them and ask the user to disambiguate

3. **Check for conflicts:**
   ```bash
   bash .claude/scripts/find-active-spec.sh
   ```
   - If another task is already `[~]`, STOP and tell the user to finish it first

4. **Find the next pending task:**
   - Read `<resolved-path>/tasks.md`
   - Find the first task with status `[ ]` whose dependencies are all `[x]` complete
   - If no eligible task exists, report that (either all done, or blocked by dependencies)

5. **Delegate to /task-run behavior:**
   - Once the next task is identified, follow the exact same process as `/task-run`:
     - Read all three spec files
     - Read CLAUDE.md Documentation Reference table and any documents cited in the design's Architecture References or the task's Details field
     - Mark the task in-progress: write `[~:$CLAUDE_SESSION_ID]` if the env var is set, otherwise `[~]`
     - Implement it
     - Stop for user review

## Example

```
User: /task-next user-auth
Claude: Resolving spec path for "user-auth"...
        Found: specs/20260216-user-auth/

        Next eligible task: T-004 (Implement registration endpoint)
        Dependencies: T-002 [x] -- satisfied

        Reading spec files...
        [proceeds with implementation]
```

If all tasks are complete:
```
User: /task-next user-auth
Claude: All tasks for user-auth are complete! (10/10)
        Run /spec-status for an overview of all features.
```
