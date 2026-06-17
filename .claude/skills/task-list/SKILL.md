---
name: task-list
description: Show tasks for a specific feature spec
arguments: feature - the feature name, e.g. user-auth
user_invocable: true
---

# /task-list <feature>

Display the task breakdown for a specific feature spec.

## Instructions

When the user runs `/task-list <feature>`:

1. **Validate the feature name:**
   - Must be provided (error if missing)

2. **Resolve the spec path:**
   ```bash
   bash .claude/scripts/resolve-spec.sh <feature>
   ```
   - If exit code 0: use the returned path
   - If exit code 1: error -- no spec found
   - If exit code 2: multiple matches found -- show them and ask the user to disambiguate

3. **Run the parse-tasks script:**
   ```bash
   bash .claude/scripts/parse-tasks.sh <resolved-path>/tasks.md
   ```

4. **Display the output** directly to the user. The script produces a formatted table with:
   - Task ID
   - Status marker
   - Title
   - Effort estimate
   - Requirements (R-NNN.Y cross-references)
   - Dependencies

5. **Suggest next actions** based on current state:
   - If tasks are pending: suggest `/task-run-all <feature>`, `/task-next <feature>`, or `/task-run <feature> <task-id>`
   - If a task is active: remind that it must be completed first
   - If all tasks are done: congratulate completion

## Example Output

```
=== Task Status: 20260216-user-auth ===

Task     Status Title                               Effort   Requirements    Depends On
-------- ------ ----------------------------------- -------- --------------- ------------
T-001    [x]    Set up authentication middleware     S        R-001.1         None
T-002    [x]    Create user model and migration      M        R-001.2, R-0... T-001
T-003    [~]    Implement login endpoint             M        R-002.1, R-0... T-002
T-004    [ ]    Implement registration endpoint      M        R-003.1         T-002
T-005    [ ]    Add JWT refresh token flow           L        R-002.3         T-003

Summary: 2/5 complete | 1 in progress | 0 skipped | 2 pending
```
