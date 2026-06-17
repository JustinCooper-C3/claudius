---
name: spec-status
description: Show dashboard of all feature specs and their progress
user_invocable: true
---

# /spec-status

Display a dashboard showing all feature specs and their task progress.

## Instructions

When the user runs `/spec-status`:

1. **Run the list-specs script:**
   ```bash
   bash .claude/scripts/list-specs.sh
   ```

2. **Display the output** directly to the user. The script produces a formatted table with:
   - Feature name (including nested paths like `apps/web/20260216-user-auth`)
   - Total tasks
   - Completed / Active / Pending / Skipped counts
   - Progress percentage

3. **If no specs exist**, show a helpful message suggesting `/spec-new <feature>`.

4. **Also check for active tasks:**
   ```bash
   bash .claude/scripts/find-active-spec.sh
   ```
   If a task is currently `[~]`, highlight it at the bottom of the dashboard.

## Note

The dashboard automatically handles nested spec paths across flat and monorepo layouts. No special flags are needed.

## Example Output

```
=== Spec Dashboard ===

Feature                        Total      Done       Active     Pending    Skipped    Progress
------------------------------ ---------- ---------- ---------- ---------- ---------- --------
20260216-user-auth             10         4          1          5          0          40%
apps/web/20260216-checkout     8          8          0          0          0          100%
global/20260216-shared-types   5          2          0          3          0          40%

Currently active: 20260216-user-auth T-005 (Implement JWT refresh)
```
