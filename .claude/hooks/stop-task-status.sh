#!/usr/bin/env bash
# stop-task-status.sh -- Stop hook
# Blocks Claude from stopping if a task is still [~] without updating its status.
# Uses a guard file to prevent infinite loops.
#
# Usage (called by Claude Code hook system):
#   bash .claude/hooks/stop-task-status.sh
#
# Output:
#   JSON with empty {} to allow or {"decision": "block", "reason": "..."} to deny

set -euo pipefail

SESSION_SUFFIX="${CLAUDE_SESSION_ID:-default}"
GUARD_FILE=".claude/.stop-hook-guard-${SESSION_SUFFIX}"

# Check for loop prevention guard
# If the guard exists and is recent (within last 30 seconds), allow stop
if [ -f "$GUARD_FILE" ]; then
  # Use find to check if file is newer than 30 seconds
  stale=$(find "$GUARD_FILE" -mmin +0.5 2>/dev/null)
  if [ -z "$stale" ]; then
    # Guard is fresh -- allow stop to prevent loop
    rm -f "$GUARD_FILE"
    echo '{}'
    exit 0
  fi
  # Guard is stale, remove it and continue
  rm -f "$GUARD_FILE"
fi

# Check for active [~] task
active=$(bash .claude/scripts/find-active-spec.sh 2>/dev/null || echo "No active task")

if echo "$active" | grep -q "^ACTIVE|"; then
  # Parse the active task info
  feature=$(echo "$active" | cut -d'|' -f2)
  task_id=$(echo "$active" | cut -d'|' -f3)
  task_title=$(echo "$active" | cut -d'|' -f4)

  # Set the guard to prevent loop on next stop attempt
  touch "$GUARD_FILE"

  echo "{
  \"decision\": \"block\",
  \"reason\": \"BLOCKED: Task $task_id ($task_title) in spec '$feature' is still marked [~] in-progress.\\n\\nBefore stopping, please either:\\n1. Mark it complete: /task-done\\n2. Or update its status in docs/specs/$feature/tasks.md\"
}"
  exit 0
fi

# No active task, allow stop
echo '{}'
