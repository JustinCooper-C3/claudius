---
name: task-done
description: Mark the current in-progress task as complete
user_invocable: true
---

# /task-done

Mark the currently active `[~]` task as complete `[x]`.

## Instructions

When the user runs `/task-done`:

1. **Find the active task:**
   ```bash
   bash .claude/scripts/find-active-spec.sh
   ```
   - If no task is `[~]`, tell the user there's nothing to mark done
   - Parse the output to get: feature name, task ID, task title

2. **Update the task status:**
   - Read `docs/specs/<feature>/tasks.md`
   - Change the task's status from `[~]` or `[~:SESSION_ID]` (any session-tagged variant) to `[x]`
   - The marker may be `[~]` (legacy) or `[~:a1b2c3d4]` (session-tagged) -- match either form
   - Update the summary line at the bottom (increment complete count, decrement in-progress)

3. **Report to the user:**
   - Confirm which task was completed
   - Show updated progress (e.g., "5/10 tasks complete")
   - Suggest next steps:
     - `/task-run-all <feature>` to run all remaining tasks sequentially
     - `/task-next <feature>` to continue with the next task
     - `/task-list <feature>` to review remaining tasks
     - `/spec-status` for overall dashboard

4. **Stop for review** -- do NOT automatically start the next task

## Example

```
User: /task-done
Claude: Marked T-003 (Implement login endpoint) as complete [x] in user-auth.

        Progress: 3/10 tasks complete

        Next steps:
        - /task-run-all user-auth -- run all remaining tasks
        - /task-next user-auth -- start next pending task
        - /task-list user-auth -- review remaining tasks
```
